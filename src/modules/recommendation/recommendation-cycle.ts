import {
    adaptRecommendationProfile,
    createDefaultRecommendationProfile,
    type ActiveRecommendationCycle,
    type CompleteRecommendationProfile,
    type EvidenceRef,
    type LegacyRecommendationCriteria,
    type PendingRestartCriteria,
    type ProfileFact,
    type RecommendationCycleStatus,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import type { ValidatedProfileExtraction } from "./profile-extraction-result.schema.ts";
import {
    normalizeBodyType,
    normalizeBrand,
    normalizeBudget,
    normalizeMileage,
    normalizeTransmission,
    normalizeYear,
} from "./profile-normalizer.ts";

export const RESTART_CONFIRMATION_QUESTION_KEY = "restart_confirmation";
export const RESTART_CONFIRMATION_MESSAGE =
    "ต้องการให้ผมเริ่มหารถให้ใหม่ตั้งแต่ต้นใช่ไหมครับ? ถ้ายืนยัน ผมจะไม่นำเงื่อนไขและรถที่แนะนำไว้ก่อนหน้านี้มาใช้ต่อครับ";
export const RESTART_SUCCESS_MESSAGE =
    "ได้ครับ งั้นเราเริ่มกันใหม่ ครั้งนี้อยากให้ผมช่วยหารถแบบไหนให้ครับ?";
export const RESTART_CANCELLED_MESSAGE =
    "ได้ครับ งั้นเราดูรถจากความต้องการเดิมกันต่อครับ";
export const RESTART_FAILED_MESSAGE =
    "ตอนนี้ผมยังเริ่มการค้นหาใหม่ให้ไม่ได้ครับ ความต้องการเดิมยังถูกเก็บไว้อย่างปลอดภัย กรุณาลองอีกครั้งภายหลังครับ";
export const IMPORTANCE_CLARIFICATION_QUESTION_KEY =
    "importance_clarification";
export const IMPORTANCE_CLARIFICATION_MESSAGE =
    "เข้าใจว่าเรื่องนี้ไม่ใช่ปัจจัยหลัก แล้วอยากให้เน้นเรื่องไหนมากกว่า เช่น ราคา ปีรถ หรือรุ่นรถ?";

type CycleContext = {
    messageId: string;
    now: string;
    createCycleId: () => string;
};

function normalizeRestartCriteria(
    criteria: LegacyRecommendationCriteria
): LegacyRecommendationCriteria {
    return {
        budgetMin:
            criteria.budgetMin === null
                ? null
                : normalizeBudget(criteria.budgetMin),
        budgetMax:
            criteria.budgetMax === null
                ? null
                : normalizeBudget(criteria.budgetMax),
        preferredBrands: criteria.preferredBrands
            .map(normalizeBrand)
            .filter(Boolean),
        avoidBrands: criteria.avoidBrands
            .map(normalizeBrand)
            .filter(Boolean),
        preferredBodyTypes: criteria.preferredBodyTypes
            .map(normalizeBodyType)
            .filter((value): value is NonNullable<typeof value> => value !== null),
        yearMin:
            criteria.yearMin === null ? null : normalizeYear(criteria.yearMin),
        yearMax:
            criteria.yearMax === null ? null : normalizeYear(criteria.yearMax),
        transmission:
            criteria.transmission === null
                ? null
                : normalizeTransmission(criteria.transmission),
        maxMileage:
            criteria.maxMileage === null
                ? null
                : normalizeMileage(criteria.maxMileage),
    };
}

export function buildPendingRestartCriteria(
    extraction: ValidatedProfileExtraction,
    context: Pick<CycleContext, "messageId" | "now"> & {
        model: string;
        promptVersion: string;
    }
): PendingRestartCriteria {
    return {
        sourceMessageId: context.messageId,
        capturedAt: context.now,
        legacyCriteria: normalizeRestartCriteria(extraction.legacyCriteria),
        usageContext: extraction.usageContext,
        concerns: extraction.concerns,
        mustHave: extraction.mustHave.map((item) => ({
            factor: item.factor,
            expectedValue: item.expectedValue ?? null,
            evidenceText: item.evidenceText,
            reason: item.reason,
        })),
        preferences: extraction.preferences.map((preference) => ({
            factor: preference.factor,
            weight: preference.weight,
            source: preference.source,
            evidenceText: preference.evidenceText,
            reason: preference.reason,
        })),
        importanceResolution: extraction.importanceResolution,
        rankingMode: extraction.rankingMode,
        model: context.model,
        promptVersion: context.promptVersion,
    };
}

function legacySnapshot(profile: CompleteRecommendationProfile): LegacyRecommendationCriteria {
    return {
        budgetMin: profile.budgetMin,
        budgetMax: profile.budgetMax,
        preferredBrands: [...profile.preferredBrands],
        avoidBrands: [...profile.avoidBrands],
        preferredBodyTypes: [...profile.preferredBodyTypes],
        yearMin: profile.yearMin,
        yearMax: profile.yearMax,
        transmission: profile.transmission,
        maxMileage: profile.maxMileage,
    };
}

function startCycle(
    profile: CompleteRecommendationProfile,
    context: CycleContext
): CompleteRecommendationProfile {
    if (profile.activeCycle.cycleId) return profile;

    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            cycleId: context.createCycleId(),
            status: "collecting",
            startedAt: context.now,
            updatedAt: context.now,
        },
    };
}

function previousStatus(cycle: ActiveRecommendationCycle): RecommendationCycleStatus {
    if (cycle.statusBeforeRestart) return cycle.statusBeforeRestart;
    return cycle.informationStatus === "sufficient" ? "ready" : "collecting";
}

export function requestRecommendationRestart(
    input: RecommendationProfile,
    context: CycleContext,
    pendingRestartCriteria: PendingRestartCriteria | null = null
): CompleteRecommendationProfile {
    const profile = startCycle(adaptRecommendationProfile(input), context);

    if (profile.activeCycle.status === "restart_pending") return profile;

    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            statusBeforeRestart:
                profile.activeCycle.status === "closed" || profile.activeCycle.status === "idle"
                    ? "collecting"
                    : profile.activeCycle.status,
            status: "restart_pending",
            restartRequestedAt: context.now,
            restartRequestMessageId: context.messageId,
            pendingRestartCriteria,
            updatedAt: context.now,
            questionState: {
                ...profile.activeCycle.questionState,
                [RESTART_CONFIRMATION_QUESTION_KEY]: "asked",
            },
        },
    };
}

export function cancelRecommendationRestart(
    input: RecommendationProfile,
    context: Pick<CycleContext, "now">,
    answer: "cancelled" | "skipped"
): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(input);
    if (profile.activeCycle.status !== "restart_pending") return profile;

    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            status: previousStatus(profile.activeCycle),
            statusBeforeRestart: null,
            restartRequestedAt: null,
            restartRequestMessageId: null,
            pendingRestartCriteria: null,
            updatedAt: context.now,
            questionState: {
                ...profile.activeCycle.questionState,
                [RESTART_CONFIRMATION_QUESTION_KEY]:
                    answer === "skipped" ? "skipped" : "answered",
            },
        },
    };
}

export function confirmRecommendationRestart(
    input: RecommendationProfile,
    context: CycleContext,
    reason: string | null = null
): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(input);
    if (profile.activeCycle.status !== "restart_pending") return profile;

    const closedCycle: ActiveRecommendationCycle = {
        ...profile.activeCycle,
        status: "closed",
        statusBeforeRestart: null,
        restartRequestedAt: null,
        restartRequestMessageId: null,
        pendingRestartCriteria: null,
        updatedAt: context.now,
        questionState: {
            ...profile.activeCycle.questionState,
            [RESTART_CONFIRMATION_QUESTION_KEY]: "answered",
        },
    };
    const fresh = createDefaultRecommendationProfile();

    return {
        ...fresh,
        longTermProfile: profile.longTermProfile,
        cycleHistory: [
            ...profile.cycleHistory,
            {
                cycle: closedCycle,
                requirementSnapshot: legacySnapshot(profile),
                closedAt: context.now,
                closeReason: reason,
            },
        ],
        activeCycle: {
            ...fresh.activeCycle,
            cycleId: context.createCycleId(),
            status: "collecting",
            startedAt: context.now,
            updatedAt: context.now,
        },
    };
}

export function applyPendingRestartCriteria(
    input: RecommendationProfile,
    pendingRestartCriteria: PendingRestartCriteria | null,
    context: CycleContext
): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(input);
    if (!pendingRestartCriteria) return profile;

    const seededProfile: CompleteRecommendationProfile = {
        ...profile,
        ...pendingRestartCriteria.legacyCriteria,
    };
    const extraction: ValidatedProfileExtraction = {
        conversationAction: "provide_info",
        scenarioIntent: "start_or_update",
        clarification: null,
        changes: [],
        usageContext: pendingRestartCriteria.usageContext,
        concerns: pendingRestartCriteria.concerns,
        mustHave: pendingRestartCriteria.mustHave.map((item) => ({
            ...item,
            source: "explicit" as const,
        })),
        preferences: pendingRestartCriteria.preferences.map((preference) => ({
            factor: preference.factor,
            rawWeight: preference.weight,
            importance: preference.weight === null ? "unclear" : "high",
            source: preference.source,
            evidenceText: preference.evidenceText,
            reason: preference.reason,
            weight: preference.weight,
        })),
        importanceResolution: pendingRestartCriteria.importanceResolution,
        importanceRelation: null,
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria: pendingRestartCriteria.legacyCriteria,
        rankingMode: pendingRestartCriteria.rankingMode,
    };

    return applyExtractionToRecommendationCycle(seededProfile, extraction, {
        ...context,
        messageId: pendingRestartCriteria.sourceMessageId,
        model: pendingRestartCriteria.model,
        promptVersion: pendingRestartCriteria.promptVersion,
        isReady: false,
    });
}

function fact(
    value: string,
    source: "explicit" | "inferred",
    evidenceText: string,
    reason: string,
    messageId: string
): ProfileFact {
    const evidence: EvidenceRef[] = [{ messageId, text: evidenceText }];
    return { value, status: source, evidence, reason };
}

function mergeFacts(current: ProfileFact[], incoming: ProfileFact[]): ProfileFact[] {
    const merged = new Map(current.map((item) => [item.value.toLocaleLowerCase("th-TH"), item]));
    incoming.forEach((item) => merged.set(item.value.toLocaleLowerCase("th-TH"), item));
    return [...merged.values()];
}

function mergeByFactor<T extends { factor: string }>(current: T[], incoming: T[]): T[] {
    const merged = new Map(
        current.map((item) => [item.factor.toLocaleLowerCase("th-TH"), item])
    );
    incoming.forEach((item) =>
        merged.set(item.factor.toLocaleLowerCase("th-TH"), item)
    );
    return [...merged.values()];
}

export function applyExtractionToRecommendationCycle(
    input: RecommendationProfile,
    extraction: ValidatedProfileExtraction,
    context: CycleContext & {
        model: string;
        promptVersion: string;
        isReady: boolean;
    }
): CompleteRecommendationProfile {
    let profile = adaptRecommendationProfile(input);
    if (
        profile.activeCycle.status === "completed" &&
        extraction.conversationAction === "search_now"
    ) {
        const completedCycle = profile.activeCycle;
        profile = {
            ...profile,
            cycleHistory: [
                ...profile.cycleHistory,
                {
                    cycle: completedCycle,
                    requirementSnapshot: legacySnapshot(profile),
                    closedAt: context.now,
                    closeReason: "booking_completed",
                },
            ],
            activeCycle: {
                ...completedCycle,
                cycleId: context.createCycleId(),
                status: "collecting",
                startedAt: context.now,
                updatedAt: context.now,
                statusBeforeRestart: null,
                restartRequestedAt: null,
                restartRequestMessageId: null,
                searchSnapshots: [],
                temporaryScenario: null,
                pendingWishlistProposal: null,
                advisorRouting: {
                    offerStatus: "not_offered",
                    offeredSpecialists: [],
                    offeredAt: null,
                    offerMessageId: null,
                    resolvedAt: null,
                },
            },
        };
    }
    profile = startCycle(profile, context);
    const cycle = profile.activeCycle;
    const budget = extraction.legacyCriteria;
    const hasBudgetChange = budget.budgetMin !== null || budget.budgetMax !== null;
    const incomingUsage = extraction.usageContext.map((item) =>
        fact(item.value, item.source, item.evidenceText, item.reason, context.messageId)
    );
    const incomingConcerns = extraction.concerns.map((item) =>
        fact(item.value, item.source, item.evidenceText, item.reason, context.messageId)
    );
    const incomingMustHave = extraction.mustHave.map((item) => ({
        factor: item.factor,
        expectedValue: item.expectedValue,
        status: "explicit" as const,
        evidence: [{ messageId: context.messageId, text: item.evidenceText }],
        reason: item.reason,
    }));
    const incomingPreferences = extraction.preferences.map((item) => ({
        factor: item.factor,
        weight: item.weight,
        status: item.source,
        evidenceMessageIds: [context.messageId],
        reason: item.reason,
        model: context.model,
        promptVersion: context.promptVersion,
        calculatedAt: context.now,
    }));
    const needsImportanceClarification =
        extraction.importanceResolution === "unresolved" &&
        extraction.preferences.length > 0;
    const resolvedImportance =
        extraction.importanceResolution === "ranked" ||
        extraction.importanceResolution === "equal";

    profile = {
        ...profile,
        activeCycle: {
            ...cycle,
            status:
                extraction.conversationAction === "search_now" || context.isReady
                    ? "ready"
                    : "collecting",
            updatedAt: context.now,
            usageContext: mergeFacts(cycle.usageContext, incomingUsage),
            concerns: mergeFacts(cycle.concerns, incomingConcerns),
            mustHave: mergeByFactor(cycle.mustHave, incomingMustHave),
            preferences: needsImportanceClarification
                ? cycle.preferences
                : mergeByFactor(cycle.preferences, incomingPreferences),
            budget: hasBudgetChange
                ? {
                      target: budget.budgetMin,
                      maximum: budget.budgetMax,
                      currency: "THB",
                      status: "explicit",
                      evidenceMessageIds: [context.messageId],
                  }
                : cycle.budget,
            questionState: needsImportanceClarification
                ? {
                      ...cycle.questionState,
                      [IMPORTANCE_CLARIFICATION_QUESTION_KEY]: "asked",
                  }
                : extraction.conversationAction === "skip" &&
                    extraction.skippedQuestionKey
                    ? {
                          ...cycle.questionState,
                          [extraction.skippedQuestionKey]: "skipped",
                      }
                    : cycle.questionState,
            pendingImportanceClarification: needsImportanceClarification
                ? {
                      factors: extraction.preferences.map(
                          (preference) => preference.factor
                      ),
                      evidenceText: extraction.preferences
                          .map((preference) => preference.evidenceText)
                          .join(" "),
                      sourceMessageId: context.messageId,
                      askedAt: context.now,
                  }
                : resolvedImportance
                  ? null
                  : cycle.pendingImportanceClarification,
            rankingMode:
                incomingPreferences.length > 0 &&
                !needsImportanceClarification
                    ? extraction.rankingMode
                    : cycle.rankingMode,
            informationStatus: context.isReady ? "sufficient" : "partial",
        },
    };

    return profile;
}
