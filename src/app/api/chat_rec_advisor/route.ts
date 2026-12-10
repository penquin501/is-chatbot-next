import { NextRequest } from "next/server";
import { z } from "zod";

import { getDatabase } from "@/lib/database";
import {
    AuthenticationRequiredError,
} from "@/lib/supabase/authenticated-user";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import {
    ADVISOR_SPECIALISTS,
} from "@/modules/recommendation/agents/advisor-selection-policy";
import { findAdvisorSearchSnapshot } from "@/modules/recommendation/agents/advisor-snapshot";
import { analyzeAdvisorSearch } from "@/modules/recommendation/agents/advisor-report-service";
import { RecommendationProfileRepository } from "@/modules/recommendation/profile-repository";
import { buildRecommendationPresentation } from "@/modules/recommendation/recommendation-presentation";
import { getOwnedSession } from "@/modules/recommendation/session-crud";
import { OwnedSessionNotFoundError } from "@/modules/recommendation/session-access-policy";
import { enterModelRunContext } from "@/modules/recommendation/model-run-context";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const pool = getDatabase();
const profileRepository = new RecommendationProfileRepository(pool);

const requestSchema = z
    .object({
        sessionId: z.string().uuid(),
        searchId: z.string().min(1).max(200),
        mode: z
            .enum(["single", "full_multi", "conditional_multi"])
            .default("conditional_multi"),
        specialists: z
            .array(
                z.enum([
                    "mechanic",
                    "valuation",
                    "document_risk",
                    "usage",
                ])
            )
            .max(4)
            .default([]),
        question: z.string().trim().min(1).max(2000).nullable().default(null),
        operation: z
            .enum(["analyze", "retry", "add_specialist"])
            .default("analyze"),
        reportId: z.string().uuid().nullable().default(null),
    })
    .strict();

function selectedSpecialists(
    input: z.infer<typeof requestSchema>
): typeof ADVISOR_SPECIALISTS {
    if (input.mode === "full_multi") return [...ADVISOR_SPECIALISTS];
    return ADVISOR_SPECIALISTS.filter((specialist) =>
        input.specialists.includes(specialist)
    );
}

export async function POST(req: NextRequest) {
    try {
        const parsed = requestSchema.safeParse(await req.json());
        if (!parsed.success) {
            return Response.json(
                { ok: false, error: "invalid advisor request" },
                { status: 400 }
            );
        }

        const authenticatedUserId = await getServerAuthenticatedUserId();
        await getOwnedSession(
            pool,
            parsed.data.sessionId,
            authenticatedUserId
        );
        enterModelRunContext({ sessionId: parsed.data.sessionId });

        const stored = await profileRepository.findBySessionId(
            parsed.data.sessionId
        );
        if (!stored || stored.userId !== authenticatedUserId) {
            throw new OwnedSessionNotFoundError();
        }

        const snapshot = findAdvisorSearchSnapshot({
            profile: stored.currentProfile,
            searchId: parsed.data.searchId,
        });
        if (!snapshot) {
            return Response.json(
                { ok: false, error: "advisor search context not found" },
                { status: 404 }
            );
        }

        const presentation = buildRecommendationPresentation(snapshot);
        const candidates = presentation.items.map((item) => item.facts);
        if (candidates.length === 0) {
            return Response.json(
                { ok: false, error: "no displayed cars to analyze" },
                { status: 422 }
            );
        }

        const specialists = selectedSpecialists(parsed.data);
        if (specialists.length === 0) {
            return Response.json(
                { ok: false, error: "at least one specialist is required" },
                { status: 400 }
            );
        }
        const existingReport = parsed.data.reportId
            ? stored.currentProfile.advisorReports.find(
                  (report) => report.reportId === parsed.data.reportId
              ) ?? null
            : null;
        if (parsed.data.operation !== "analyze") {
            if (!existingReport) {
                return Response.json(
                    { ok: false, error: "advisor report not found" },
                    { status: 404 }
                );
            }
            const retryable = new Set(existingReport.results
                .filter((result) => result.status === "failed")
                .map((result) => result.specialist));
            const completed = new Set(existingReport.results
                .filter((result) => result.status !== "failed")
                .map((result) => result.specialist));
            const invalidRetry = parsed.data.operation === "retry" &&
                specialists.some((specialist) => !retryable.has(specialist));
            const duplicateAddition = parsed.data.operation === "add_specialist" &&
                specialists.some((specialist) => completed.has(specialist));
            if (invalidRetry || duplicateAddition) {
                return Response.json(
                    { ok: false, error: invalidRetry
                        ? "only failed specialist sections can be retried"
                        : "specialist section already exists" },
                    { status: 409 }
                );
            }
        }

        const encoder = new TextEncoder();
        const stream = new ReadableStream({
            async start(controller) {
                const send = (value: unknown) =>
                    controller.enqueue(
                        encoder.encode(`data: ${JSON.stringify(value)}\n\n`)
                    );
                let heartbeat: ReturnType<typeof setInterval> | null = null;
                try {
                    send({
                        type: "advisor-status",
                        status: "analyzing",
                        searchId: snapshot.searchId,
                        operation: parsed.data.operation,
                        specialists,
                    });
                    heartbeat = setInterval(() => {
                        try {
                            controller.enqueue(
                                encoder.encode(": advisor-processing\n\n")
                            );
                        } catch {
                            if (heartbeat) clearInterval(heartbeat);
                        }
                    }, 15_000);
                    const report = await analyzeAdvisorSearch({
                        pool,
                        sessionId: parsed.data.sessionId,
                        userId: authenticatedUserId,
                        profile: stored.currentProfile,
                        searchId: snapshot.searchId,
                        mode: parsed.data.mode,
                        specialists,
                        question: parsed.data.question,
                        operation: parsed.data.operation,
                        reportId: parsed.data.reportId,
                    });
                    report.results.forEach((result) =>
                        send({
                            type: "specialist-result",
                            searchId: snapshot.searchId,
                            ...result,
                        })
                    );
                    send({ type: "advisor-report", report });
                    send({
                        type: "advisor-done",
                        searchId: snapshot.searchId,
                        reportId: report.reportId,
                        ...report.metrics,
                    });
                } catch (error) {
                    console.error("advisor stream failed:", error);
                    send({
                        type: "advisor-error",
                        message:
                            "ยังไม่สามารถวิเคราะห์ข้อมูลรถชุดนี้ได้ในขณะนี้",
                    });
                } finally {
                    if (heartbeat) clearInterval(heartbeat);
                    controller.close();
                }
            },
        });

        return new Response(stream, {
            headers: {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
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
        console.error("chat_rec_advisor POST error:", error);
        return Response.json(
            { ok: false, error: "internal server error" },
            { status: 500 }
        );
    }
}
