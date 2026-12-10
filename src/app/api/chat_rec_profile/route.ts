import { NextRequest } from "next/server";
import { getDatabase } from "@/lib/database";
import { INITIAL_RECOMMENDATION_PROFILE } from "@/modules/recommendation/profile-state";
import {
    getMissingProfileFields,
    processProfileUpdate,
} from "@/modules/recommendation/profile-pipeline";
import {
    adaptRecommendationProfile,
    type RecommendationProfile,
    type RankingSnapshot,
} from "@/modules/recommendation/profile-types";
import {
    buildAssistantMessage,
    buildRefusalMessage,
} from "@/modules/recommendation/assistant-response-builder";
import {
    classifyIntent,
    resolveChatIntent,
} from "@/modules/recommendation/intent-router";
import { streamRecommendationExplanation } from "@/modules/recommendation/recommendation-explainer";
import { streamAssistantReply } from "@/modules/recommendation/assistant-reply-generator";
import { buildProfileSummary } from "@/modules/recommendation/profile-summary";
import { updateReadySessionTitle } from "@/modules/recommendation/session-title-generator";
import {
    embedConversationTurn,
    searchSimilarMessages,
} from "@/modules/recommendation/message-embeddings";
import { buildRagContext } from "@/modules/recommendation/message-rag-context";
import { embedProfile } from "@/modules/recommendation/profile-embeddings";
import { extractProfileProposal } from "@/modules/recommendation/profile-extraction-service";
import {
    applyExtractionToRecommendationCycle,
    applyPendingRestartCriteria,
    buildPendingRestartCriteria,
    IMPORTANCE_CLARIFICATION_MESSAGE,
    cancelRecommendationRestart,
    confirmRecommendationRestart,
    RESTART_CANCELLED_MESSAGE,
    RESTART_CONFIRMATION_MESSAGE,
    RESTART_FAILED_MESSAGE,
    RESTART_SUCCESS_MESSAGE,
    requestRecommendationRestart,
} from "@/modules/recommendation/recommendation-cycle";
import { resetRecommendationSession } from "@/modules/recommendation/reset-recommendation-session";
import { reduceProfileChangeEvents } from "@/modules/recommendation/profile-event-reducer";
import { RecommendationProfileRepository } from "@/modules/recommendation/profile-repository";
import {
    saveRecommendationProfileWithSessionLock,
} from "@/modules/recommendation/profile-concurrency";
import {
    searchCandidatesForCycle,
    shouldSearchCars,
    type CandidateSearchResult,
} from "@/modules/recommendation/car-search";
import { rerankLatestSearchSnapshot } from "@/modules/recommendation/candidate-ranking";
import {
    buildRecommendationPresentation,
    buildRerankingAssistantMessage,
    buildSearchAssistantMessage,
} from "@/modules/recommendation/recommendation-presentation";
import {
    appendGuardEvent,
    buildSalesSafeProfile,
    evaluateSalesInput,
    guardSalesOutput,
    SALES_CONVERSATION_POLICY_VERSION,
} from "@/modules/recommendation/conversation-policy";
import { planNextQuestion } from "@/modules/recommendation/question-policy";
import {
    applyLongTermPreferenceAction,
    planLongTermPreferenceQuestion,
} from "@/modules/recommendation/long-term-preference-policy";
import { PostgresChatMessageHistory } from "@langchain/community/stores/message/postgres";
import {
    readStoredMessageContent,
    readStoredMessageRole,
} from "@/modules/recommendation/chat-message-history";
import { buildRecommendationHistoryEvents } from "@/modules/recommendation/recommendation-history";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import {
    AuthenticationRequiredError,
} from "@/lib/supabase/authenticated-user";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import {
    OwnedSessionNotFoundError,
    requireOwnedSession,
    resolveChatSessionAccess,
} from "@/modules/recommendation/session-access-policy";
import {
    acceptTemporaryScenario,
    acceptTemporaryScenarioPartial,
    attachScenarioSearchProfile,
    describeTemporaryScenario,
    discardTemporaryScenario,
    profileWithTemporaryScenario,
    upsertTemporaryScenario,
} from "@/modules/recommendation/temporary-scenario";
import { resolveProfileInterpretationRouting } from "@/modules/recommendation/profile-interpretation-routing";
import { isReturningSearchMessage } from "@/modules/recommendation/returning-search-message";
import {
    BookingStatusNotEligibleError,
    BookingVehicleNotPresentedError,
    confirmSessionBooking,
} from "@/modules/recommendation/session-booking";
import { updateDealerCarStatus } from "@/modules/recommendation/dealer-booking-api";
import { recordBusinessDashboardEvent } from "@/modules/recommendation/business-dashboard-events";
import {
    bookingCandidateLabel,
    classifyNaturalLanguageBooking,
    pendingBookingRequestFor,
    resolveBookingTarget,
} from "@/modules/recommendation/natural-language-booking";
import {
    classifyWishlistProposalAnswer,
    createWishlistProfileProposal,
    describeWishlistProfileProposal,
    isWishlistPersonalizationRequest,
    resolveWishlistProfileProposal,
} from "@/modules/recommendation/wishlist-personalization";
import {
    applyAdvisorSelectionDecision,
    selectAdvisorPolicy,
    type AdvisorSelectionDecision,
} from "@/modules/recommendation/agents/advisor-selection-policy";
import { analyzeAdvisorSearch } from "@/modules/recommendation/agents/advisor-report-service";
import { enterModelRunContext } from "@/modules/recommendation/model-run-context";
import {
    parseRejectAllSearchInteraction,
    profileContainsSearch,
    REJECT_ALL_SEARCH_MESSAGE,
    REJECT_ALL_SEARCH_FOLLOW_UP,
} from "@/modules/recommendation/search-feedback-action";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const pool = getDatabase();
const rawProfileRepository = new RecommendationProfileRepository(pool);
type ProfileSaveInput = Omit<
    Parameters<typeof saveRecommendationProfileWithSessionLock>[0],
    "pool"
>;
const profileRepository = {
    findBySessionId: rawProfileRepository.findBySessionId.bind(
        rawProfileRepository
    ),
    save: (input: ProfileSaveInput) =>
        saveRecommendationProfileWithSessionLock({ pool, ...input }),
};

type ChatSessionRow = {
    id: string;
    user_id: string;
    title: string;
    created_at: string;
};

async function getOwnedChatSession(
    sessionId: string,
    userId: string
): Promise<ChatSessionRow | null> {
    const client = await pool.connect();
    try {
        const result = await client.query<ChatSessionRow>(
            `
      SELECT id, user_id, title, created_at
      FROM chat_sessions
      WHERE id = $1 AND user_id = $2
      LIMIT 1
      `,
            [sessionId, userId]
        );

        return result.rows[0] ?? null;
    } finally {
        client.release();
    }
}

async function createChatSession(userId: string, message: string): Promise<string> {
    const client = await pool.connect();
    try {
        const title =
            message.slice(0, 50) + (message.length > 50 ? "..." : "");

        const result = await client.query<{ id: string }>(
            `
      INSERT INTO chat_sessions (title, user_id)
      VALUES ($1, $2)
      RETURNING id
      `,
            [title || "New Chat", userId]
        );

        return result.rows[0].id;
    } finally {
        client.release();
    }
}

// บันทึกคำตอบของ assistant ลง chat_messages
// user message ถูกบันทึกทันทีหลัง resolve session แล้ว เพื่อรองรับการปิดแท็บระหว่าง stream
async function saveConversationTurn(params: {
    sessionId: string;
    userMessage?: string;
    assistantMessage: string;
}): Promise<void> {
    const messageHistory = new PostgresChatMessageHistory({
        sessionId: params.sessionId,
        tableName: "chat_messages",
        pool,
    });

    await messageHistory.addMessage(new AIMessage(params.assistantMessage));
}

async function saveUserMessage(params: {
    sessionId: string;
    userMessage: string;
}): Promise<void> {
    const messageHistory = new PostgresChatMessageHistory({
        sessionId: params.sessionId,
        tableName: "chat_messages",
        pool,
    });
    await messageHistory.addUserMessage(params.userMessage);
}

async function saveAssistantMessage(params: {
    sessionId: string;
    assistantMessage: string;
}): Promise<void> {
    const messageHistory = new PostgresChatMessageHistory({
        sessionId: params.sessionId,
        tableName: "chat_messages",
        pool,
    });
    await messageHistory.addMessage(new AIMessage(params.assistantMessage));
}

// บันทึกสรุปความต้องการลง chat_sessions.summary (เรียกเมื่อ requirement ครบ = READY)
async function updateSessionSummary(
    sessionId: string,
    summary: string
): Promise<void> {
    const client = await pool.connect();
    try {
        await client.query(
            `UPDATE chat_sessions SET summary = $1 WHERE id = $2`,
            [summary, sessionId]
        );
    } finally {
        client.release();
    }
}

async function buildPolicyResponse(params: {
    sessionId: string;
    userId: string;
    userMessage: string;
    assistantMessage: string;
    profile: ReturnType<typeof adaptRecommendationProfile>;
    lastExtractedProfile: RecommendationProfile | null | undefined;
    guardCode: string;
    action: "allowed" | "refused" | "fallback" | "referred";
    now: string;
}): Promise<Response> {
    const guardedProfile = appendGuardEvent(params.profile, {
        guardCode: params.guardCode,
        action: params.action,
        occurredAt: params.now,
    });
    await profileRepository.save({
        sessionId: params.sessionId,
        userId: params.userId,
        currentProfile: guardedProfile,
        lastExtractedProfile:
            params.lastExtractedProfile ?? INITIAL_RECOMMENDATION_PROFILE,
        isValid: true,
        errors: [],
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
        async start(controller) {
            const send = (value: unknown) =>
                controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
                );
            try {
                send({ type: "text-delta", delta: params.assistantMessage });
                await saveConversationTurn({
                    sessionId: params.sessionId,
                    userMessage: params.userMessage,
                    assistantMessage: params.assistantMessage,
                });
                send({
                    type: "profile",
                    currentProfile: guardedProfile,
                    isValid: true,
                    missingFields: [],
                    nextAction: "ASK_MORE",
                    errors: [],
                });
                send({
                    type: "conversation-guard",
                    guardCode: params.guardCode,
                    policyVersion: SALES_CONVERSATION_POLICY_VERSION,
                    action: params.action,
                });
                send({ type: "done" });
            } finally {
                controller.close();
            }
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "x-session-id": params.sessionId,
        },
    });
}

async function buildTemporaryScenarioResponse(params: {
    sessionId: string;
    userMessage: string;
    assistantMessage: string;
    profile: RecommendationProfile;
    candidateSearch?: CandidateSearchResult | null;
}): Promise<Response> {
    const encoder = new TextEncoder();
    const profile = adaptRecommendationProfile(params.profile);
    const stream = new ReadableStream({
        async start(controller) {
            const send = (value: unknown) =>
                controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
                );
            try {
                send({ type: "text-delta", delta: params.assistantMessage });
                await saveConversationTurn({
                    sessionId: params.sessionId,
                    userMessage: params.userMessage,
                    assistantMessage: params.assistantMessage,
                });
                send({
                    type: "profile",
                    currentProfile: profile,
                    isValid: true,
                    missingFields: [],
                    nextAction: "READY",
                    errors: [],
                });
                if (params.candidateSearch) {
                    const snapshot = params.candidateSearch.snapshot;
                    send({
                        type: "car-search",
                        searchId: snapshot.searchId,
                        cycleId: snapshot.cycleId,
                        filteringRuleVersion: snapshot.filteringRuleVersion,
                        candidates:
                            params.candidateSearch.groups.eligible.map(
                                (candidate) => candidate.facts
                            ),
                        needsVerification:
                            params.candidateSearch.groups.needsVerification,
                        excluded:
                            params.candidateSearch.groups.excluded.map(
                                (candidate) => ({
                                    vehicleId: candidate.vehicleId,
                                    decisions: candidate.decisions,
                                })
                            ),
                        ranking:
                            snapshot.rankings[snapshot.rankings.length - 1] ??
                            null,
                        presentation:
                            buildRecommendationPresentation(snapshot),
                    });
                }
                send({ type: "done" });
            } catch (error) {
                console.error("temporary scenario response error:", error);
                send({ type: "error", error: "internal server error" });
            } finally {
                controller.close();
            }
        },
    });
    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "x-session-id": params.sessionId,
        },
    });
}

function latestAdvisorSearchId(
    profile: ReturnType<typeof adaptRecommendationProfile>
): string | null {
    const snapshots = [
        ...profile.cycleHistory.flatMap(
            (archive) => archive.cycle.searchSnapshots
        ),
        ...profile.activeCycle.searchSnapshots,
    ].sort((left, right) => left.searchedAt.localeCompare(right.searchedAt));
    return snapshots[snapshots.length - 1]?.searchId ?? null;
}

async function buildAdvisorInvocationResponse(params: {
    sessionId: string;
    userId: string;
    userMessage: string;
    profile: ReturnType<typeof adaptRecommendationProfile>;
    decision: AdvisorSelectionDecision;
    searchId: string;
}): Promise<Response> {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
        async start(controller) {
            const send = (value: unknown) =>
                controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
                );
            let assistantMessage =
                "สรุปภาพรวมรถอันดับต้นให้แล้ว หากอยากเจาะลึก สามารถเลือกขอคำแนะนำจากผู้เชี่ยวชาญแต่ละด้านได้";
            try {
                send({
                    type: "advisor-status",
                    status: "analyzing",
                    searchId: params.searchId,
                    mode: params.decision.mode,
                    specialists: params.decision.specialists,
                });
                const report = await analyzeAdvisorSearch({
                    pool,
                    sessionId: params.sessionId,
                    userId: params.userId,
                    profile: params.profile,
                    searchId: params.searchId,
                    mode: params.decision.mode,
                    specialists: params.decision.specialists,
                    question: params.userMessage,
                });
                const currentProfile = {
                    ...params.profile,
                    advisorReports: [
                        ...params.profile.advisorReports.filter(
                            (item) => item.reportId !== report.reportId
                        ),
                        report,
                    ],
                };
                send({ type: "advisor-report", report });
                send({
                    type: "profile",
                    currentProfile,
                    isValid: true,
                    missingFields: [],
                    nextAction: "READY",
                    errors: [],
                });
                send({ type: "text-delta", delta: assistantMessage });
                send({
                    type: "advisor-done",
                    searchId: params.searchId,
                    reportId: report.reportId,
                    mode: report.mode,
                    ...report.metrics,
                });
                await saveConversationTurn({
                    sessionId: params.sessionId,
                    userMessage: params.userMessage,
                    assistantMessage,
                });
                send({ type: "done" });
            } catch (error) {
                console.error("main chat advisor invocation failed:", error);
                assistantMessage =
                    "ตอนนี้ยังรวบรวมคำแนะนำจากผู้เชี่ยวชาญไม่ได้ สามารถลองใหม่ภายหลังได้";
                send({ type: "text-delta", delta: assistantMessage });
                send({
                    type: "advisor-error",
                    message: assistantMessage,
                });
                await saveConversationTurn({
                    sessionId: params.sessionId,
                    userMessage: params.userMessage,
                    assistantMessage,
                }).catch((historyError) =>
                    console.error(
                        "advisor failure history error:",
                        historyError
                    )
                );
                send({ type: "done" });
            } finally {
                controller.close();
            }
        },
    });
    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "x-session-id": params.sessionId,
        },
    });
}

async function buildNumericClarificationResponse(params: {
    sessionId: string;
    userId: string;
    userMessage: string;
    assistantMessage: string;
    profile: ReturnType<typeof adaptRecommendationProfile>;
    lastExtractedProfile: RecommendationProfile | null | undefined;
}): Promise<Response> {
    await profileRepository.save({
        sessionId: params.sessionId,
        userId: params.userId,
        currentProfile: params.profile,
        lastExtractedProfile:
            params.lastExtractedProfile ?? INITIAL_RECOMMENDATION_PROFILE,
        isValid: true,
        errors: [],
    });
    await saveConversationTurn({
        sessionId: params.sessionId,
        userMessage: params.userMessage,
        assistantMessage: params.assistantMessage,
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
        start(controller) {
            const send = (value: unknown) =>
                controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
                );
            send({ type: "text-delta", delta: params.assistantMessage });
            send({
                type: "profile",
                currentProfile: params.profile,
                isValid: true,
                missingFields: [],
                nextAction: "ASK_MORE",
                errors: [],
            });
            send({ type: "done" });
            controller.close();
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "x-session-id": params.sessionId,
        },
    });
}

function buildRestartFailureResponse(params: {
    sessionId: string;
    userMessage: string;
    profile: ReturnType<typeof adaptRecommendationProfile>;
}): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
        async start(controller) {
            const send = (value: unknown) =>
                controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
                );
            try {
                send({
                    type: "text-delta",
                    delta: RESTART_FAILED_MESSAGE,
                });
                send({
                    type: "profile",
                    currentProfile: params.profile,
                    isValid: true,
                    missingFields: [],
                    nextAction: "ASK_MORE",
                    errors: [],
                });
                send({ type: "done" });
                await saveConversationTurn({
                    sessionId: params.sessionId,
                    userMessage: params.userMessage,
                    assistantMessage: RESTART_FAILED_MESSAGE,
                }).catch((historyError) =>
                    console.error(
                        "chat_rec_profile restart failure history error:",
                        historyError
                    )
                );
            } finally {
                controller.close();
            }
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "x-session-id": params.sessionId,
        },
    });
}

async function confirmPendingNaturalLanguageBooking(params: {
    sessionId: string;
    userId: string;
}): Promise<{ profile: RecommendationProfile; label: string }> {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const owned = await client.query(
            "SELECT 1 FROM chat_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE",
            [params.sessionId, params.userId]
        );
        if (!owned.rows[0]) throw new OwnedSessionNotFoundError();

        const repository = new RecommendationProfileRepository(client);
        const stored = await repository.findBySessionId(params.sessionId);
        const profile = stored?.currentProfile
            ? adaptRecommendationProfile(stored.currentProfile)
            : null;
        const pending = profile?.activeCycle.pendingBookingRequest ?? null;
        if (!profile || !pending || !pending.vehicleId) {
            throw new BookingVehicleNotPresentedError();
        }

        const candidate = profile.activeCycle.searchSnapshots
            .flatMap((snapshot) => snapshot.candidates)
            .find((item) => item.vehicleId === pending.vehicleId);
        if (!candidate) throw new BookingVehicleNotPresentedError();

        const previous = candidate.facts.saleStatusId;
        if (previous !== null && previous !== undefined && previous >= 4) {
            throw new BookingStatusNotEligibleError();
        }

        const now = new Date().toISOString();
        await updateDealerCarStatus({
            carId: pending.vehicleId,
            saleStatusId: 4,
            ...(previous === 1 || previous === 2 || previous === 3
                ? { previousSaleStatusId: previous }
                : {}),
        });
        await recordBusinessDashboardEvent(client, {
            eventKey: `${params.sessionId}:${pending.vehicleId}:booking-attempted:${now}`,
            eventType: "booking_attempted",
            sessionId: params.sessionId,
            cycleId: profile.activeCycle.cycleId,
            searchId: profile.activeCycle.searchSnapshots
                .find((snapshot) => snapshot.candidates.some((item) => item.vehicleId === pending.vehicleId))
                ?.searchId ?? null,
            vehicleId: pending.vehicleId,
            occurredAt: now,
            facts: candidate.facts,
            saleStatusId: 4,
            metadata: { source: "natural_language" },
        });
        const booked = confirmSessionBooking({
            profile,
            vehicleId: pending.vehicleId,
            now,
        });
        const updated = {
            ...booked,
            activeCycle: {
                ...booked.activeCycle,
                pendingBookingRequest: null,
            },
        };
        await repository.save({
            sessionId: params.sessionId,
            userId: params.userId,
            currentProfile: updated,
            lastExtractedProfile:
                stored?.lastExtractedProfile ?? INITIAL_RECOMMENDATION_PROFILE,
            isValid: true,
            errors: [],
        });

        const bookingEvent = updated.bookingEvents.at(-1);
        const booking = updated.bookings.find(
            (item) => item.vehicleId === pending.vehicleId
        );
        if (bookingEvent) {
            await recordBusinessDashboardEvent(client, {
                eventKey: `${params.sessionId}:${pending.vehicleId}:${bookingEvent.action}:${bookingEvent.occurredAt}`,
                eventType: "booking_confirmed",
                sessionId: params.sessionId,
                cycleId: bookingEvent.cycleId,
                searchId: bookingEvent.searchId,
                vehicleId: pending.vehicleId,
                occurredAt: bookingEvent.occurredAt,
                facts: booking?.facts ?? candidate.facts,
                saleStatusId: 4,
                metadata: { source: "natural_language" },
            });
        }
        await client.query("COMMIT");
        return {
            profile: updated,
            label: bookingCandidateLabel(candidate),
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

export async function POST(req: NextRequest) {
    try {
        const authenticatedUserId = await getServerAuthenticatedUserId();
        const body = await req.json();
        const { sessionId, message } = body;
        const interaction = parseRejectAllSearchInteraction(body?.interaction);

        if (typeof message !== "string" || message.trim() === "") {
            return Response.json(
                { ok: false, error: "message is required" },
                { status: 400 }
            );
        }
        if (body?.interaction !== undefined && !interaction) {
            return Response.json(
                { ok: false, error: "invalid interaction" },
                { status: 400 }
            );
        }
        if (
            interaction &&
            (typeof sessionId !== "string" || sessionId.trim() === "")
        ) {
            return Response.json(
                { ok: false, error: "sessionId is required for interaction" },
                { status: 400 }
            );
        }

        const {
            sessionId: currentSessionId,
            userId: currentUserId,
        } = await resolveChatSessionAccess(
            {
                requestedSessionId: sessionId,
                authenticatedUserId,
                message,
            },
            {
                findOwnedSession: getOwnedChatSession,
                createSession: createChatSession,
            }
        );
        // บันทึก user ก่อนขั้นตอน extraction/search ที่อาจใช้เวลานาน
        await saveUserMessage({
            sessionId: currentSessionId,
            userMessage: message,
        });
        enterModelRunContext({ sessionId: currentSessionId });

        // ===============================================
        // Scope gate: คัดเจตนาก่อนเข้า flow หลัก (ดู docs/REQUIREMENTS.md ข้อ 9)
        // off_topic / forbidden → ตอบปฏิเสธ (stream) ไม่เข้า extraction/pipeline และไม่อัปเดต profile
        // แต่ยังบันทึก turn ลง chat_messages เพื่อให้ประวัติครบ
        // ===============================================
        // โหลดประวัติครั้งเดียว — ใช้เป็นบริบทให้ intent router + ส่งต่อให้ generator ในสตรีม
        // (assistant response จะถูกบันทึกหลังสตรีม ส่วน user ถูกบันทึกไว้แล้ว)
        let priorHistory: BaseMessage[] = [];
        try {
            priorHistory = await new PostgresChatMessageHistory({
                sessionId: currentSessionId,
                tableName: "chat_messages",
                pool,
            }).getMessages();
        } catch (historyError) {
            console.error("chat_rec_profile load history error:", historyError);
        }

        // ข้อความบอทล่าสุด (คำถามที่เพิ่งถาม) ใช้เป็นบริบทคัดเจตนาคำตอบสั้นๆ
        const lastAssistant = [...priorHistory]
            .reverse()
            .find((m) => m instanceof AIMessage);
        const lastAssistantText =
            typeof lastAssistant?.content === "string" ? lastAssistant.content : "";

        const existingProfileRow =
            await profileRepository.findBySessionId(currentSessionId);
        let existingProfile = adaptRecommendationProfile(
            existingProfileRow?.currentProfile
        );

        if (interaction) {
            if (!profileContainsSearch(existingProfile, interaction.searchId)) {
                return Response.json(
                    { ok: false, error: "search not found in session" },
                    { status: 400 }
                );
            }
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: REJECT_ALL_SEARCH_MESSAGE,
                assistantMessage: REJECT_ALL_SEARCH_FOLLOW_UP,
                profile: existingProfile,
            });
        }

        const messageId = crypto.randomUUID();
        const now = new Date().toISOString();
        if (isReturningSearchMessage(message)) {
            // “สนใจแบบเดิม” means the persisted main requirements, never a
            // still-active What-if scenario. Resolve this deterministically
            // before extraction so the model cannot mix both profiles.
            existingProfile = discardTemporaryScenario(existingProfile, now);
        }

        const bookingAction = classifyNaturalLanguageBooking(
            message,
            existingProfile.activeCycle.pendingBookingRequest
        );
        if (bookingAction.kind === "confirm") {
            if (
                existingProfile.activeCycle.pendingBookingRequest &&
                !existingProfile.activeCycle.pendingBookingRequest.vehicleId
            ) {
                return buildTemporaryScenarioResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    assistantMessage:
                        "กรุณาระบุคันที่ต้องการจองก่อนครับ เช่น พิมพ์ว่า ‘คันแรก’",
                    profile: existingProfile,
                });
            }
            try {
                const confirmed = await confirmPendingNaturalLanguageBooking({
                    sessionId: currentSessionId,
                    userId: currentUserId,
                });
                return buildTemporaryScenarioResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    assistantMessage: `บันทึกคำขอจอง ${confirmed.label} เรียบร้อยแล้วครับ`,
                    profile: confirmed.profile,
                });
            } catch (error) {
                const assistantMessage =
                    error instanceof BookingStatusNotEligibleError
                        ? "รถคันนี้ไม่พร้อมให้จองในขณะนี้ครับ"
                        : error instanceof BookingVehicleNotPresentedError
                          ? "ไม่พบรถคันที่ขอจองในผลการค้นหาของบทสนทนานี้ครับ"
                          : "บันทึกคำขอจองไม่สำเร็จครับ ลองเลือกคันจากผลการค้นหาอีกครั้งได้ครับ";
                return buildTemporaryScenarioResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    assistantMessage,
                    profile: existingProfile,
                });
            }
        }

        if (bookingAction.kind === "cancel") {
            const clearedProfile = {
                ...existingProfile,
                activeCycle: {
                    ...existingProfile.activeCycle,
                    pendingBookingRequest: null,
                },
            };
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: clearedProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile ??
                    INITIAL_RECOMMENDATION_PROFILE,
                isValid: true,
                errors: [],
            });
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: message,
                assistantMessage:
                    "ได้ครับ ยกเลิกคำขอจองไว้ก่อนแล้ว ยังไม่มีการบันทึกการจองครับ",
                profile: clearedProfile,
            });
        }

        if (bookingAction.kind === "request") {
            const target = resolveBookingTarget(existingProfile, message);
            if (target.kind === "none") {
                return buildTemporaryScenarioResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    assistantMessage:
                        "ยังไม่มีรถในผลการค้นหาที่เลือกจองได้ครับ ลองค้นหาหรือเลือกดูรถก่อน แล้วค่อยขอจองได้ครับ",
                    profile: existingProfile,
                });
            }
            if (target.kind === "ambiguous") {
                const choices = target.candidates
                    .slice(0, 3)
                    .map(
                        (candidate, index) =>
                            `คันที่ ${index + 1}: ${bookingCandidateLabel(candidate)}`
                    )
                    .join("\n");
                const snapshot = existingProfile.activeCycle.searchSnapshots.at(-1);
                const pendingSelection = snapshot
                    ? {
                          vehicleId: null,
                          searchId: snapshot.searchId,
                          cycleId: snapshot.cycleId,
                          requestedAt: now,
                      }
                    : null;
                const selectionProfile = pendingSelection
                    ? {
                          ...existingProfile,
                          activeCycle: {
                              ...existingProfile.activeCycle,
                              pendingBookingRequest: pendingSelection,
                          },
                      }
                    : existingProfile;
                if (pendingSelection) {
                    await profileRepository.save({
                        sessionId: currentSessionId,
                        userId: currentUserId,
                        currentProfile: selectionProfile,
                        lastExtractedProfile:
                            existingProfileRow?.lastExtractedProfile ??
                            INITIAL_RECOMMENDATION_PROFILE,
                        isValid: true,
                        errors: [],
                    });
                }
                return buildTemporaryScenarioResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    assistantMessage:
                        `มีรถหลายคันในผลล่าสุดครับ ต้องการจองคันไหน?\n${choices}`,
                    profile: selectionProfile,
                });
            }

            const pendingProfile = {
                ...existingProfile,
                activeCycle: {
                    ...existingProfile.activeCycle,
                    pendingBookingRequest: pendingBookingRequestFor({
                        profile: existingProfile,
                        candidate: target.candidate,
                        requestedAt: now,
                    }),
                },
            };
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: pendingProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile ??
                    INITIAL_RECOMMENDATION_PROFILE,
                isValid: true,
                errors: [],
            });
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: message,
                assistantMessage: `ต้องการจอง ${bookingCandidateLabel(target.candidate)} ใช่ไหมครับ? ถ้ายืนยัน พิมพ์ “ยืนยัน” ได้เลยครับ`,
                profile: pendingProfile,
            });
        }

        const pendingWishlistProposal =
            existingProfile.activeCycle.pendingWishlistProposal;
        if (isWishlistPersonalizationRequest(message)) {
            const proposedProfile = pendingWishlistProposal
                ? existingProfile
                : createWishlistProfileProposal({
                      profile: existingProfile,
                      proposalId: crypto.randomUUID(),
                      now,
                  });
            const proposalMessage =
                describeWishlistProfileProposal(proposedProfile);
            const assistantMessage = proposalMessage ??
                (existingProfile.wishlist.length === 0
                    ? "ยังไม่มีรถที่เก็บไว้ในบทสนทนานี้ เมื่อพบคันที่สนใจ สามารถกด “สนใจคันนี้” เพื่อเก็บไว้ใช้แนะนำต่อได้"
                    : "รถที่เก็บไว้มีหลายแบบ จึงยังสรุปแนวที่สนใจไม่ได้ชัดเจน อยากให้เน้นคันไหนหรือคุณสมบัติอะไรเป็นพิเศษ");

            if (proposalMessage && !pendingWishlistProposal) {
                await profileRepository.save({
                    sessionId: currentSessionId,
                    userId: currentUserId,
                    currentProfile: proposedProfile,
                    lastExtractedProfile:
                        existingProfileRow?.lastExtractedProfile ??
                        INITIAL_RECOMMENDATION_PROFILE,
                    isValid: true,
                    errors: [],
                });
            }
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: message,
                assistantMessage,
                profile: proposedProfile,
            });
        }

        if (pendingWishlistProposal) {
            const answer = classifyWishlistProposalAnswer(message);
            const resolvedProfile = resolveWishlistProfileProposal({
                profile: existingProfile,
                answer,
                messageId,
                now,
                createCycleId: () => crypto.randomUUID(),
            });

            if (answer === "confirm") {
                let searchedProfile = resolvedProfile;
                let candidateSearch: CandidateSearchResult | null = null;
                let assistantMessage =
                    "ปรับเป็นความต้องการหลักแล้ว และจัดตัวเลือกใหม่จากเงื่อนไขที่ยืนยันไว้";
                try {
                    candidateSearch = await searchCandidatesForCycle({
                        sessionId: currentSessionId,
                        profile: resolvedProfile,
                    }, { dashboardDatabase: pool });
                    searchedProfile = candidateSearch.profile;
                } catch (wishlistSearchError) {
                    console.error(
                        "wishlist personalization car search error:",
                        wishlistSearchError
                    );
                    assistantMessage =
                        "ปรับเป็นความต้องการหลักแล้ว แต่ตอนนี้ยังค้นหาตัวเลือกใหม่ไม่ได้ สามารถลองค้นหาอีกครั้งภายหลังได้";
                }

                await profileRepository.save({
                    sessionId: currentSessionId,
                    userId: currentUserId,
                    currentProfile: searchedProfile,
                    lastExtractedProfile:
                        existingProfileRow?.lastExtractedProfile ??
                        INITIAL_RECOMMENDATION_PROFILE,
                    isValid: true,
                    errors: [],
                });
                const summary = buildProfileSummary(searchedProfile);
                if (summary) {
                    await updateSessionSummary(currentSessionId, summary);
                }
                return buildTemporaryScenarioResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    assistantMessage,
                    profile: searchedProfile,
                    candidateSearch,
                });
            }

            if (answer === "reject") {
                await profileRepository.save({
                    sessionId: currentSessionId,
                    userId: currentUserId,
                    currentProfile: resolvedProfile,
                    lastExtractedProfile:
                        existingProfileRow?.lastExtractedProfile ??
                        INITIAL_RECOMMENDATION_PROFILE,
                    isValid: true,
                    errors: [],
                });
                return buildTemporaryScenarioResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    assistantMessage:
                        "ได้ จะใช้ความต้องการหลักเดิมต่อโดยไม่เปลี่ยนจากรถที่เก็บไว้",
                    profile: resolvedProfile,
                });
            }

            // A non-answer clears the one-time proposal without interrupting
            // the user's new request. The normal flow below handles this turn.
            existingProfile = resolvedProfile;
        }

        const inputPolicy = evaluateSalesInput(message);
        if (inputPolicy.kind !== "proceed" && inputPolicy.response) {
            return buildPolicyResponse({
                sessionId: currentSessionId,
                userId: currentUserId,
                userMessage: message,
                assistantMessage: inputPolicy.response,
                profile: existingProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile,
                guardCode: inputPolicy.guardCode,
                action:
                    inputPolicy.kind === "technical_safety"
                        ? "referred"
                        : inputPolicy.kind === "prompt_injection"
                          ? "refused"
                          : "allowed",
                now,
            });
        }

        const advisorDecision = await selectAdvisorPolicy({
            message,
            lastAssistantMessage: lastAssistantText,
            routingState: existingProfile.activeCycle.advisorRouting,
        });
        const advisorRouting = applyAdvisorSelectionDecision({
            state: existingProfile.activeCycle.advisorRouting,
            decision: advisorDecision,
            messageId,
            now,
        });
        if (
            advisorRouting !== existingProfile.activeCycle.advisorRouting
        ) {
            existingProfile = {
                ...existingProfile,
                activeCycle: {
                    ...existingProfile.activeCycle,
                    advisorRouting,
                    updatedAt: now,
                },
            };
        }
        const advisorSearchId = latestAdvisorSearchId(existingProfile);

        if (advisorDecision.action === "offer" && advisorSearchId) {
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: existingProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile ??
                    INITIAL_RECOMMENDATION_PROFILE,
                isValid: true,
                errors: [],
            });
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: message,
                assistantMessage:
                    "รถชุดนี้มีหลายประเด็นที่ควรพิจารณาร่วมกัน ต้องการให้ผู้เชี่ยวชาญช่วยวิเคราะห์เพิ่มเติมไหม",
                profile: existingProfile,
            });
        }

        if (advisorDecision.action === "invoke") {
            if (!advisorSearchId) {
                return buildTemporaryScenarioResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    assistantMessage:
                        "ยังไม่มีชุดรถให้ผู้เชี่ยวชาญวิเคราะห์ ลองค้นหารถที่สนใจก่อน แล้วขอคำแนะนำเพิ่มเติมได้",
                    profile: existingProfile,
                });
            }
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: existingProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile ??
                    INITIAL_RECOMMENDATION_PROFILE,
                isValid: true,
                errors: [],
            });
            return buildAdvisorInvocationResponse({
                sessionId: currentSessionId,
                userId: currentUserId,
                userMessage: message,
                profile: existingProfile,
                decision: advisorDecision,
                searchId: advisorSearchId,
            });
        }

        if (
            advisorDecision.offerResponse === "decline" &&
            existingProfile.activeCycle.advisorRouting.offerStatus ===
                "declined"
        ) {
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: existingProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile ??
                    INITIAL_RECOMMENDATION_PROFILE,
                isValid: true,
                errors: [],
            });
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: message,
                assistantMessage:
                    "ได้ จะใช้ข้อมูลรถและเงื่อนไขที่มีช่วยพิจารณาต่อโดยไม่เรียกผู้เชี่ยวชาญ",
                profile: existingProfile,
            });
        }

        const classifiedIntent = await classifyIntent(message, lastAssistantText);
        const hasExistingRecommendationCycle = Boolean(
            existingProfile.activeCycle.cycleId
        );
        const hasPendingRestart =
            existingProfile.activeCycle.status === "restart_pending";
        const intent = resolveChatIntent({
            classifiedIntent,
            message,
            hasExistingRecommendationCycle,
            hasPendingRestart,
        });
        const cycleContext = {
            messageId,
            now,
            createCycleId: () => crypto.randomUUID(),
        };

        // A restart request never clears data immediately. It moves the active
        // recommendation cycle to restart_pending and asks exactly once.
        if (intent === "reset") {
            const resetExtraction = await extractProfileProposal({
                messageId,
                message,
                previousQuestion: lastAssistantText,
                currentUnderstanding: existingProfile,
                questionState: existingProfile.activeCycle.questionState,
            });
            const pendingRestartCriteria = buildPendingRestartCriteria(
                resetExtraction.proposal,
                {
                    ...cycleContext,
                    model: resetExtraction.model,
                    promptVersion: resetExtraction.promptVersion,
                }
            );
            const pendingProfile = requestRecommendationRestart(
                existingProfile,
                cycleContext,
                pendingRestartCriteria
            );
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: pendingProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile ??
                    INITIAL_RECOMMENDATION_PROFILE,
                isValid: true,
                errors: [],
            });

            const resetMessage = RESTART_CONFIRMATION_MESSAGE;
            const resetSessionId = currentSessionId;
            const resetEncoder = new TextEncoder();
            const resetStream = new ReadableStream({
                async start(controller) {
                    const send = (obj: unknown) =>
                        controller.enqueue(
                            resetEncoder.encode(`data: ${JSON.stringify(obj)}\n\n`)
                        );
                    try {
                        send({ type: "text-delta", delta: resetMessage });
                        await saveConversationTurn({
                            sessionId: resetSessionId,
                            userMessage: message,
                            assistantMessage: resetMessage,
                        });
                        send({
                            type: "profile",
                            currentProfile: pendingProfile,
                            isValid: true,
                            missingFields: [],
                            nextAction: "ASK_MORE",
                            errors: [],
                        });
                        send({ type: "done" });
                    } catch (streamError) {
                        console.error(
                            "chat_rec_profile reset stream error:",
                            streamError
                        );
                        send({
                            type: "error",
                            error:
                                streamError instanceof Error
                                    ? streamError.message
                                    : "stream error",
                        });
                    } finally {
                        controller.close();
                    }
                },
            });

            return new Response(resetStream, {
                headers: {
                    "Content-Type": "text/event-stream; charset=utf-8",
                    "Cache-Control": "no-cache, no-transform",
                    Connection: "keep-alive",
                    "x-session-id": currentSessionId,
                },
            });
        }

        if (
            intent === "restart_confirm" &&
            existingProfile.activeCycle.status === "restart_pending"
        ) {
            const pendingRestartCriteria =
                existingProfile.activeCycle.pendingRestartCriteria;
            let restartedProfile = confirmRecommendationRestart(
                existingProfile,
                cycleContext
            );
            restartedProfile = applyPendingRestartCriteria(
                restartedProfile,
                pendingRestartCriteria,
                cycleContext
            );
            const restartedMissingFields = getMissingProfileFields(
                restartedProfile
            );
            try {
                await resetRecommendationSession({
                    pool,
                    sessionId: currentSessionId,
                    userId: currentUserId,
                    restartedProfile,
                    lastExtractedProfile: restartedProfile,
                });
            } catch (resetError) {
                console.error(
                    "chat_rec_profile atomic restart error:",
                    resetError
                );
                return buildRestartFailureResponse({
                    sessionId: currentSessionId,
                    userMessage: message,
                    profile: existingProfile,
                });
            }

            const hasCapturedCriteria = Boolean(
                pendingRestartCriteria &&
                (pendingRestartCriteria.legacyCriteria.budgetMin !== null ||
                    pendingRestartCriteria.legacyCriteria.budgetMax !== null ||
                    pendingRestartCriteria.legacyCriteria.preferredBrands.length > 0 ||
                    pendingRestartCriteria.legacyCriteria.preferredBodyTypes.length > 0 ||
                    pendingRestartCriteria.usageContext.length > 0 ||
                    pendingRestartCriteria.concerns.length > 0 ||
                    pendingRestartCriteria.mustHave.length > 0 ||
                    pendingRestartCriteria.preferences.length > 0)
            );
            const responseMessage = hasCapturedCriteria
                ? "ได้ครับ เริ่มรอบใหม่ตามเงื่อนไขที่แจ้งไว้แล้วครับ"
                : RESTART_SUCCESS_MESSAGE;
            const encoder = new TextEncoder();
            const stream = new ReadableStream({
                async start(controller) {
                    const send = (value: unknown) =>
                        controller.enqueue(
                            encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
                        );
                    try {
                        send({ type: "text-delta", delta: responseMessage });
                        await saveConversationTurn({
                            sessionId: currentSessionId,
                            userMessage: message,
                            assistantMessage: responseMessage,
                        });
                        send({
                            type: "recommendation-reset",
                            cycleId: restartedProfile.activeCycle.cycleId,
                        });
                        send({
                            type: "profile",
                            currentProfile: restartedProfile,
                            isValid: true,
                            missingFields: restartedMissingFields,
                            nextAction:
                                restartedMissingFields.length === 0
                                    ? "READY"
                                    : "ASK_MORE",
                            errors: [],
                        });
                        send({ type: "done" });
                    } finally {
                        controller.close();
                    }
                },
            });
            return new Response(stream, {
                headers: {
                    "Content-Type": "text/event-stream; charset=utf-8",
                    "Cache-Control": "no-cache, no-transform",
                    Connection: "keep-alive",
                    "x-session-id": currentSessionId,
                },
            });
        }

        if (
            intent === "restart_cancel" &&
            existingProfile.activeCycle.status === "restart_pending"
        ) {
            const continuedProfile = cancelRecommendationRestart(
                existingProfile,
                { now },
                "cancelled"
            );
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: continuedProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile ??
                    INITIAL_RECOMMENDATION_PROFILE,
                isValid: true,
                errors: [],
            });

            const responseMessage = RESTART_CANCELLED_MESSAGE;
            const encoder = new TextEncoder();
            const stream = new ReadableStream({
                async start(controller) {
                    const send = (value: unknown) =>
                        controller.enqueue(
                            encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
                        );
                    try {
                        send({ type: "text-delta", delta: responseMessage });
                        await saveConversationTurn({
                            sessionId: currentSessionId,
                            userMessage: message,
                            assistantMessage: responseMessage,
                        });
                        send({
                            type: "profile",
                            currentProfile: continuedProfile,
                            isValid: true,
                            missingFields: [],
                            nextAction: "ASK_MORE",
                            errors: [],
                        });
                        send({ type: "done" });
                    } finally {
                        controller.close();
                    }
                },
            });
            return new Response(stream, {
                headers: {
                    "Content-Type": "text/event-stream; charset=utf-8",
                    "Cache-Control": "no-cache, no-transform",
                    Connection: "keep-alive",
                    "x-session-id": currentSessionId,
                },
            });
        }

        // A non-answer to the confirmation resumes the old cycle and marks the
        // question skipped. The assistant does not ask it again in this turn.
        if (
            intent === "in_scope" &&
            existingProfile.activeCycle.status === "restart_pending"
        ) {
            existingProfile = cancelRecommendationRestart(
                existingProfile,
                { now },
                "skipped"
            );
        }

        if (
            intent === "off_topic" ||
            intent === "forbidden" ||
            intent === "refer_specialist"
        ) {
            // refer_specialist ไม่ใช่การปฏิเสธเพราะนอกขอบเขต แต่เป็นการยอมรับว่าไม่มีข้อมูล
            // แล้วส่งต่อผู้เชี่ยวชาญที่ร้าน จึงบันทึก action เป็น "referred" ไม่ใช่ "refused"
            return buildPolicyResponse({
                sessionId: currentSessionId,
                userId: currentUserId,
                userMessage: message,
                assistantMessage: buildRefusalMessage(intent),
                profile: existingProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile,
                guardCode:
                    intent === "forbidden"
                        ? "input_forbidden_business_data"
                        : intent === "refer_specialist"
                          ? "input_no_system_data"
                          : "input_off_topic",
                action:
                    intent === "refer_specialist" ? "referred" : "refused",
                now,
            });
        }

        const extraction = await extractProfileProposal({
            messageId,
            message,
            previousQuestion: lastAssistantText,
            currentUnderstanding: existingProfile,
            questionState: existingProfile.activeCycle.questionState,
        });
        const extractedProfile = extraction.legacyProfile;
        const interpretationRouting = resolveProfileInterpretationRouting({
            proposal: extraction.proposal,
            hasActiveScenario:
                existingProfile.activeCycle.temporaryScenario !== null,
        });
        const temporaryScenarioIntent = interpretationRouting.scenarioIntent;

        if (interpretationRouting.clarificationMessage) {
            return buildNumericClarificationResponse({
                sessionId: currentSessionId,
                userId: currentUserId,
                userMessage: message,
                assistantMessage: interpretationRouting.clarificationMessage,
                profile: existingProfile,
                lastExtractedProfile:
                    existingProfileRow?.lastExtractedProfile,
            });
        }

        if (
            temporaryScenarioIntent === "accept_all" ||
            temporaryScenarioIntent === "discard"
        ) {
            const updatedProfile =
                temporaryScenarioIntent === "accept_all"
                    ? acceptTemporaryScenario(existingProfile, now)
                    : discardTemporaryScenario(existingProfile, now);
            const responseMessage =
                temporaryScenarioIntent === "accept_all"
                    ? "จะใช้แนวทางนี้เป็นความต้องการหลักสำหรับการค้นหาครั้งต่อไป"
                    : "กลับมาดูตัวเลือกตามความต้องการก่อนหน้านี้กันต่อ";
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: updatedProfile,
                lastExtractedProfile: extractedProfile,
                isValid: true,
                errors: [],
            });
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: message,
                assistantMessage: responseMessage,
                profile: updatedProfile,
            });
        }

        if (temporaryScenarioIntent === "accept_partial") {
            const updatedProfile = acceptTemporaryScenarioPartial({
                profile: existingProfile,
                extractedCriteria: extraction.proposal.legacyCriteria,
                now,
            });
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: updatedProfile,
                lastExtractedProfile: extractedProfile,
                isValid: true,
                errors: [],
            });
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: message,
                assistantMessage:
                    "ได้ครับ ผมปรับเฉพาะส่วนที่ระบุไว้แล้ว ส่วนอื่นกลับไปใช้ตามที่คุยกันก่อนหน้า",
                profile: updatedProfile,
            });
        }

        if (
            temporaryScenarioIntent === "start_or_update" &&
            existingProfile.activeCycle.cycleId
        ) {
            let scenarioProfile = upsertTemporaryScenario({
                profile: existingProfile,
                extractedCriteria: extraction.proposal.legacyCriteria,
                message,
                messageId,
                now,
                createScenarioId: () => crypto.randomUUID(),
            });
            let candidateSearch: CandidateSearchResult | null = null;
            let responseMessage = `ได้ครับ เดี๋ยวผมลองดู${describeTemporaryScenario(
                scenarioProfile
            )}ให้ก่อน ถ้ายังไม่ถูกใจ เราค่อยกลับมาดูตัวเลือกตามที่คุยกันไว้`;
            try {
                candidateSearch = await searchCandidatesForCycle({
                    sessionId: currentSessionId,
                    profile: profileWithTemporaryScenario(scenarioProfile),
                }, { dashboardDatabase: pool });
                scenarioProfile = attachScenarioSearchProfile({
                    mainProfile: scenarioProfile,
                    searchedProfile: candidateSearch.profile,
                });
            } catch (scenarioSearchError) {
                console.error(
                    "temporary scenario car search error:",
                    scenarioSearchError
                );
                responseMessage =
                    "ผมเก็บเงื่อนไขที่อยากลองไว้แล้ว แต่ตอนนี้ยังค้นหาตัวเลือกให้ไม่ได้ครับ ความต้องการหลักยังไม่ได้เปลี่ยน";
            }
            await profileRepository.save({
                sessionId: currentSessionId,
                userId: currentUserId,
                currentProfile: scenarioProfile,
                lastExtractedProfile: extractedProfile,
                isValid: true,
                errors: [],
            });
            return buildTemporaryScenarioResponse({
                sessionId: currentSessionId,
                userMessage: message,
                assistantMessage: responseMessage,
                profile: scenarioProfile,
                candidateSearch,
            });
        }

        const eventProfile = reduceProfileChangeEvents(
            existingProfile,
            extraction.proposal.changes,
            {
                messageId,
                now,
                model: extraction.model,
                promptVersion: extraction.promptVersion,
            }
        );

        // skipExplanation: route จะ stream explanation เองแบบ token (ไม่ให้ pipeline เรียก invoke ซ้ำ)
        const pipelineResult = await processProfileUpdate(
            eventProfile,
            extractedProfile,
            { skipExplanation: true }
        );

        const { missingFields, nextAction } = pipelineResult;

        const profileWithLegacyUpdate = {
            ...pipelineResult.profile,
            longTermProfile: eventProfile.longTermProfile,
            activeCycle: eventProfile.activeCycle,
            cycleHistory: eventProfile.cycleHistory,
            wishlist: eventProfile.wishlist,
            interestEvents: eventProfile.interestEvents,
            wishlistPersonalizationEvents:
                eventProfile.wishlistPersonalizationEvents,
            bookings: eventProfile.bookings,
            bookingEvents: eventProfile.bookingEvents,
        };
        let finalProfile = pipelineResult.isValid
            ? applyExtractionToRecommendationCycle(
                  profileWithLegacyUpdate,
                  extraction.proposal,
                  {
                      ...cycleContext,
                      model: extraction.model,
                      promptVersion: extraction.promptVersion,
                      isReady: pipelineResult.nextAction === "READY",
                  }
              )
            : existingProfile;
        finalProfile = applyLongTermPreferenceAction({
            profile: finalProfile,
            action: extraction.proposal.longTermPreferenceAction,
            messageId,
            now,
            model: extraction.model,
            promptVersion: extraction.promptVersion,
            conversationAction: extraction.proposal.conversationAction,
        });
        const questionCandidates = [...missingFields];
        const hasBrandConflict = pipelineResult.errors.some((error) =>
            error.startsWith("brand conflict:")
        );
        const hasBudgetRangeError = pipelineResult.errors.some((error) =>
            error.includes(
                "budgetMin must be less than or equal to budgetMax"
            )
        );
        if (hasBrandConflict || hasBudgetRangeError) {
            questionCandidates.length = 0;
            if (hasBrandConflict)
                questionCandidates.push("resolve_brand_conflict");
            if (hasBudgetRangeError)
                questionCandidates.push("resolve_budget_range");
        }
        if (nextAction === "READY") {
            if (finalProfile.yearMin === null && finalProfile.yearMax === null)
                questionCandidates.push("year");
            if (finalProfile.transmission === null)
                questionCandidates.push("transmission");
            if (finalProfile.maxMileage === null)
                questionCandidates.push("mileage");
        }
        const longTermQuestion = planLongTermPreferenceQuestion({
            profile: finalProfile,
            action: extraction.proposal.longTermPreferenceAction,
            conversationAction: extraction.proposal.conversationAction,
        });
        const needsImportanceClarification =
            extraction.proposal.importanceResolution === "unresolved" &&
            extraction.proposal.preferences.length > 0;
        const questionPlan = needsImportanceClarification
            ? {
                  profile: longTermQuestion.profile,
                  askableMissingFields: [] as string[],
                  questionKey: "importance_clarification",
                  deterministicQuestion:
                      IMPORTANCE_CLARIFICATION_MESSAGE,
              }
            : longTermQuestion.deterministicQuestion
            ? {
                  profile: longTermQuestion.profile,
                  askableMissingFields: [] as string[],
                  questionKey: "long_term_preference_opt_in",
                  deterministicQuestion:
                      longTermQuestion.deterministicQuestion,
              }
            : planNextQuestion({
                  profile: longTermQuestion.profile,
                  missingFields: questionCandidates,
                  conversationAction:
                      extraction.proposal.conversationAction,
                  userMessage: message,
              });
        finalProfile = questionPlan.profile;
        const responseMissingFields = questionPlan.askableMissingFields;
        const deterministicQuestion = questionPlan.deterministicQuestion;

        let candidateSearch: CandidateSearchResult | null = null;
        let reranking: RankingSnapshot | null = null;
        let candidateSearchError: string | null = null;
        if (shouldSearchCars(extraction.proposal.conversationAction)) {
            try {
                candidateSearch = await searchCandidatesForCycle({
                    sessionId: currentSessionId,
                    profile: finalProfile,
                }, { dashboardDatabase: pool });
                finalProfile = candidateSearch.profile;
            } catch (searchError) {
                console.error("chat_rec_profile car search error:", searchError);
                candidateSearchError = "ไม่สามารถค้นหารถจากระบบได้ในขณะนี้";
            }
        } else if (
            finalProfile.activeCycle.searchSnapshots.length > 0 &&
            extraction.proposal.importanceResolution !== "unresolved" &&
            (extraction.proposal.preferences.length > 0 ||
                extraction.proposal.changes.some(
                    (change) =>
                        change.field === "preferences" ||
                        change.field === "appearanceFeedback"
                ))
        ) {
            const result = rerankLatestSearchSnapshot({
                profile: finalProfile,
                rankedAt: now,
            });
            finalProfile = result.profile;
            reranking = result.ranking;
        }
        pipelineResult.profile = finalProfile;

        await profileRepository.save({
            sessionId: currentSessionId,
            userId: currentUserId,
            currentProfile: finalProfile,
            lastExtractedProfile: extractedProfile,
            isValid: pipelineResult.isValid,
            errors: pipelineResult.errors,
        });

        // ใช้ค่า non-null ใน closure ของ stream ได้อย่างปลอดภัย
        const sessionIdForStream = currentSessionId;

        // ===============================================
        // ส่งคำตอบแบบ SSE stream (text-delta)
        //  - READY: ส่ง template prefix ทันที แล้ว stream token ของ explanation LLM
        //  - ASK_MORE / error: ส่ง template message (instant)
        // หลัง stream จบ: บันทึก user + assistant ลง chat_messages (Task 1.1)
        // ===============================================
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
            async start(controller) {
                let fullText = "";
                const send = (obj: unknown) =>
                    controller.enqueue(
                        encoder.encode(`data: ${JSON.stringify(obj)}\n\n`)
                    );
                const pushText = (delta: string) => {
                    if (!delta) return;
                    fullText += delta;
                };
                // ใช้กับ token จาก LLM stream โดยตรง — ส่งออกไปหน้าบ้านทันทีทีละ token
                // (ต่างจาก pushText ที่แค่สะสมไว้เฉยๆ สำหรับข้อความ template ที่ไม่ต้อง stream)
                let streamedLive = false;
                const pushAndSendText = (delta: string) => {
                    if (!delta) return;
                    fullText += delta;
                    streamedLive = true;
                    send({ type: "text-delta", delta });
                };

                try {
                    // ใช้ประวัติที่โหลดไว้แล้วก่อน classifyIntent (ไม่โหลดซ้ำ)
                    // turn ปัจจุบันยังไม่ถูกบันทึก → history นี้เป็นบทสนทนาก่อนหน้าล้วน
                    const history: BaseMessage[] = priorHistory;

                    const profile = adaptRecommendationProfile(
                        pipelineResult.profile
                    );
                    const salesSafeProfile = buildSalesSafeProfile(profile);
                    const latestSearchSnapshot =
                        profile.activeCycle?.searchSnapshots?.[
                            profile.activeCycle.searchSnapshots.length - 1
                        ];
                    const recommendationContext = latestSearchSnapshot
                        ? buildRecommendationPresentation(latestSearchSnapshot)
                        : null;

                    // RAG (Task 5.3): ดึงบริบทคล้ายกันจากบทสนทนา session เดียวกัน (นอก window ล่าสุด)
                    // ทำตอนนี้ได้เพราะ turn ปัจจุบันยังไม่ถูก embed (embed หลัง stream) → ได้เฉพาะของเก่า
                    const ragContext = profile.activeCycle.cycleId
                        ? await buildRagContext({
                              query: message,
                              sessionId: sessionIdForStream,
                              cycleId: profile.activeCycle.cycleId,
                              allowLegacyWithoutCycleId:
                                  profile.cycleHistory.length === 0,
                          }, { search: searchSimilarMessages })
                        : "";

                    // field เสริมที่ยังไม่รู้ → ใช้ชี้ว่าควรชวนคุยต่อเรื่องอะไร (เก็บข้อมูลให้ลึกขึ้น)
                    const missingDetails = responseMissingFields.filter(
                        (field) =>
                            field === "year" ||
                            field === "transmission" ||
                            field === "mileage"
                    );

                    if (reranking && recommendationContext) {
                        pushText(
                            buildRerankingAssistantMessage(
                                recommendationContext
                            )
                        );
                    } else if (deterministicQuestion) {
                        pushText(deterministicQuestion);
                    } else if (
                        extraction.proposal.conversationAction ===
                            "search_now" &&
                        recommendationContext
                    ) {
                        pushText(
                            buildSearchAssistantMessage(
                                recommendationContext,
                                finalProfile
                            )
                        );
                    } else if (
                        extraction.proposal.conversationAction ===
                            "search_now" &&
                        candidateSearchError
                    ) {
                        pushText(
                            "ผมลองค้นหาตามเงื่อนไขแล้วครับ แต่ระบบค้นหารถยังไม่พร้อมในขณะนี้ คุณสามารถกดลองค้นหาอีกครั้งได้ครับ"
                        );
                    } else if (nextAction === "READY" && pipelineResult.isValid) {
                        // READY: ตอบแบบที่ปรึกษาการขาย — ยืนยัน + insight + ถามต่อ 1 ข้อ
                        // (ไม่ปิดท้ายด้วย template เพื่อไม่ให้เป็นทางตัน) ; ว่าง → fallback template
                        try {
                            const explanationStream =
                                await streamRecommendationExplanation({
                                    userMessage: message,
                                    profile: salesSafeProfile,
                                    missingDetails,
                                    history,
                                    ragContext,
                                    mayAskQuestion:
                                        responseMissingFields.length > 0,
                                    recommendationContext,
                                });
                            for await (const piece of explanationStream) {
                                pushAndSendText(piece);
                            }
                        } catch (explanationError) {
                            console.error(
                                "chat_rec_profile READY stream error:",
                                explanationError
                            );
                        }

                        if (!fullText) {
                            pushText(
                                buildAssistantMessage({
                                    nextAction,
                                    missingFields: responseMissingFields,
                                    currentProfile: salesSafeProfile,
                                    recommendationMessage: null,
                                    errors: pipelineResult.errors,
                                })
                            );
                        }
                    } else {
                        // ASK_MORE: ตอบกลับเพื่อถามข้อมูลที่ยังขาด
                        // - error เฉพาะ (brand conflict / budget range กลับหัว) → ใช้ template ตายตัว
                        //   เพราะต้องสื่อสารตรงเป๊ะ ไม่ปล่อยให้ LLM แต่ง
                        // - กรณีปกติ → stream คำตอบจาก LLM แบบ token (context-aware, ไม่ตอบซ้ำเดิม)
                        const errs = pipelineResult.errors;
                        const hasDeterministicError =
                            (responseMissingFields.includes(
                                "resolve_brand_conflict"
                            ) &&
                                errs.some((e) =>
                                    e.startsWith("brand conflict:")
                                )) ||
                            (responseMissingFields.includes(
                                "resolve_budget_range"
                            ) &&
                                errs.some((e) =>
                                    e.includes(
                                        "budgetMin must be less than or equal to budgetMax"
                                    )
                                ));

                        if (hasDeterministicError) {
                            pushText(
                                buildAssistantMessage({
                                    nextAction,
                                    missingFields: responseMissingFields,
                                    currentProfile: salesSafeProfile,
                                    recommendationMessage: null,
                                    errors: errs,
                                })
                            );
                        } else {
                            // stream LLM reply; ถ้าล้มเหลว/ว่าง → fallback เป็น template
                            if (responseMissingFields.length > 0) {
                                try {
                                    const replyStream =
                                        await streamAssistantReply({
                                            userMessage: message,
                                            profile: salesSafeProfile,
                                            missingFields:
                                                responseMissingFields,
                                            history,
                                            ragContext,
                                            recommendationContext,
                                        });
                                    for await (const piece of replyStream) {
                                        pushAndSendText(piece);
                                    }
                                } catch (replyError) {
                                    console.error(
                                        "chat_rec_profile ASK_MORE stream error:",
                                        replyError
                                    );
                                }
                            } else {
                                pushText(
                                    "ข้อมูลหลักครบแล้วครับ ต้องการให้ผมค้นหารถตามเงื่อนไขนี้เลยไหมครับ?"
                                );
                            }

                            if (!fullText) {
                                pushText(
                                    buildAssistantMessage({
                                        nextAction,
                                        missingFields: responseMissingFields,
                                        currentProfile: salesSafeProfile,
                                        recommendationMessage: null,
                                        errors: errs,
                                    })
                                );
                            }
                        }
                    }

                    const outputGuard = guardSalesOutput({
                        text: fullText,
                        allowedData: {
                            profile: salesSafeProfile,
                            recommendation: recommendationContext,
                        },
                    });
                    if (!streamedLive) {
                        // ข้อความ deterministic/template ไม่เคย stream มาก่อน → ส่งครั้งเดียวเหมือนเดิม
                        send({ type: "text-delta", delta: fullText });
                    }
                    // ตัดสินใจของ PO: ข้อความที่แสดง/บันทึกต้องเป็น raw output จาก AI เสมอ
                    // (ใช้วัดผลความเข้าใจของโมเดลจริง) — guard ยังประเมินและ log ไว้เป็นข้อมูลวิจัย
                    // แต่ไม่แทนที่ข้อความที่ผู้ใช้เห็น/ที่บันทึกลง history อีกต่อไป
                    if (!outputGuard.allowed) {
                        finalProfile = appendGuardEvent(finalProfile, {
                            guardCode: outputGuard.guardCode,
                            action: "fallback",
                            occurredAt: now,
                        });
                        pipelineResult.profile = finalProfile;
                        await profileRepository.save({
                            sessionId: sessionIdForStream,
                            userId: currentUserId,
                            currentProfile: finalProfile,
                            lastExtractedProfile: extractedProfile,
                            isValid: pipelineResult.isValid,
                            errors: pipelineResult.errors,
                        });
                        send({
                            type: "conversation-guard",
                            guardCode: outputGuard.guardCode,
                            policyVersion: SALES_CONVERSATION_POLICY_VERSION,
                            action: "fallback",
                        });
                    }

                    // บันทึกเฉพาะคำตอบของ assistant เพราะ user message ถูกบันทึกก่อนเริ่ม stream แล้ว
                    await saveAssistantMessage({
                        sessionId: sessionIdForStream,
                        assistantMessage: fullText,
                    });

                    // embed turn ลง pgvector (Phase 5, Task 5.1)
                    // helper จัดการ error เองภายใน → ไม่ทำให้ flow ล้ม
                    if (profile.activeCycle.cycleId) {
                        await embedConversationTurn({
                            sessionId: sessionIdForStream,
                            cycleId: profile.activeCycle.cycleId,
                            userMessage: message,
                            assistantMessage: fullText,
                        });
                    }

                    // requirement ครบ (READY) → บันทึกสรุปความต้องการลง chat_sessions.summary
                    if (nextAction === "READY" && pipelineResult.isValid) {
                        try {
                            const summary = buildProfileSummary(
                                pipelineResult.profile
                            );
                            if (summary) {
                                await updateSessionSummary(
                                    sessionIdForStream,
                                    summary
                                );
                                await updateReadySessionTitle({
                                    pool,
                                    sessionId: sessionIdForStream,
                                    userId: currentUserId,
                                    summary,
                                });
                            }

                            // embed profile ต่อ session (Phase 5, Task 5.2) — error-safe
                            await embedProfile({
                                sessionId: sessionIdForStream,
                                userId: currentUserId,
                                profile,
                            });
                        } catch (summaryError) {
                            console.error(
                                "chat_rec_profile update summary error:",
                                summaryError
                            );
                        }
                    }

                    // ส่ง metadata ปิดท้าย
                    send({
                        type: "profile",
                        currentProfile: pipelineResult.profile,
                        isValid: pipelineResult.isValid,
                        missingFields,
                        nextAction,
                        errors: pipelineResult.errors,
                    });
                    if (candidateSearch) {
                        const latestRanking =
                            candidateSearch.snapshot.rankings[
                                candidateSearch.snapshot.rankings.length - 1
                            ] ?? null;
                        const presentation =
                            buildRecommendationPresentation(
                                candidateSearch.snapshot
                            );
                        send({
                            type: "car-search",
                            searchId: candidateSearch.snapshot.searchId,
                            cycleId: candidateSearch.snapshot.cycleId,
                            filteringRuleVersion:
                                candidateSearch.snapshot.filteringRuleVersion,
                            candidates: candidateSearch.groups.eligible.map(
                                (candidate) => candidate.facts
                            ),
                            needsVerification:
                                candidateSearch.groups.needsVerification,
                            excluded: candidateSearch.groups.excluded.map(
                                (candidate) => ({
                                    vehicleId: candidate.vehicleId,
                                    decisions: candidate.decisions,
                                })
                            ),
                            ranking: latestRanking,
                            presentation,
                        });
                    } else if (reranking) {
                        const latestSearchSnapshot =
                            finalProfile.activeCycle.searchSnapshots[
                                finalProfile.activeCycle.searchSnapshots.length - 1
                            ];
                        send({
                            type: "car-ranking",
                            searchId: latestSearchSnapshot?.searchId ?? null,
                            ranking: reranking,
                            presentation: latestSearchSnapshot
                                ? buildRecommendationPresentation(
                                      latestSearchSnapshot
                                  )
                                : null,
                        });
                    } else if (candidateSearchError) {
                        send({
                            type: "car-search-error",
                            error: candidateSearchError,
                        });
                    }
                    send({ type: "done" });
                } catch (streamError) {
                    console.error("chat_rec_profile stream error:", streamError);
                    send({
                        type: "error",
                        error:
                            streamError instanceof Error
                                ? streamError.message
                                : "stream error",
                    });
                } finally {
                    controller.close();
                }
            },
        });

        return new Response(stream, {
            headers: {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
                "x-session-id": currentSessionId,
            },
        });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) {
            return Response.json(
                { ok: false, error: "authentication required" },
                { status: 401 }
            );
        }
        if (error instanceof OwnedSessionNotFoundError) {
            return Response.json(
                { ok: false, error: "session not found" },
                { status: 404 }
            );
        }
        console.error("chat_rec_profile POST error:", error);

        return Response.json(
            {
                ok: false,
                error: "internal server error",
            },
            { status: 500 }
        );
    }
}

// GET: คืนประวัติข้อความของ session เพื่อแสดงใน UI (Task 1.2)
// อ่านจาก chat_messages (รูปแบบ LangChain) → { messages: [{ id, role, content, createdAt }] }
export async function GET(req: NextRequest) {
    try {
        const authenticatedUserId = await getServerAuthenticatedUserId();
        const { searchParams } = new URL(req.url);
        const sessionId = searchParams.get("sessionId");

        if (!sessionId) {
            return Response.json(
                { ok: false, error: "sessionId is required" },
                { status: 400 }
            );
        }

        await requireOwnedSession({
            sessionId,
            authenticatedUserId,
            findOwnedSession: getOwnedChatSession,
        });

        const client = await pool.connect();
        try {
            const result = await client.query<{
                id: number;
                message: unknown;
                message_type: string;
                created_at: string;
            }>(
                `
        SELECT id, message, message->>'type' AS message_type, created_at
        FROM chat_messages
        WHERE session_id = $1
          AND EXISTS (
            SELECT 1
            FROM chat_sessions
            WHERE id = $1::uuid AND user_id = $2
          )
        ORDER BY created_at ASC, id ASC
        `,
                [sessionId, authenticatedUserId]
            );

            const messages = result.rows.map((row) => ({
                id: `history-${row.id}`,
                role: readStoredMessageRole(row.message_type),
                content: readStoredMessageContent(row.message),
                createdAt: row.created_at,
            }));

            const storedProfile =
                await profileRepository.findBySessionId(sessionId);
            const recommendationEvents = buildRecommendationHistoryEvents({
                messages,
                profile: storedProfile?.currentProfile ?? null,
            });

            return Response.json({
                ok: true,
                messages,
                recommendationEvents,
                currentProfile: storedProfile?.currentProfile ?? null,
                isReady: storedProfile?.isValid ?? false,
            });
        } finally {
            client.release();
        }
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) {
            return Response.json(
                { ok: false, error: "authentication required" },
                { status: 401 }
            );
        }
        if (error instanceof OwnedSessionNotFoundError) {
            return Response.json(
                { ok: false, error: "session not found" },
                { status: 404 }
            );
        }
        console.error("chat_rec_profile GET error:", error);

        return Response.json(
            {
                ok: false,
                error: "internal server error",
                detail: error instanceof Error ? error.message : "unknown error",
            },
            { status: 500 }
        );
    }
}
