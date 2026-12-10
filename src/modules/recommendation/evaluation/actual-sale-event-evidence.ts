import { z } from "zod";

import { ACTUAL_SALE_BASELINE_RESULT } from "./actual-sale-result.ts";

export const ACTUAL_SALE_EVENT_EVIDENCE_VERSION =
    "wp5-actual-sale-event-evidence-v1";

const eventTypeSchema = z.enum(["presented", "interested", "booked"]);

const eventSchema = z.object({
    type: eventTypeSchema,
    occurredAt: z.string().datetime(),
    source: z.literal("synthetic-evaluation"),
});

const caseEvidenceSchema = z.object({
    caseId: z.enum(["A", "B", "C"]),
    carId: z.string().min(1),
    rank: z.number().int().positive(),
    events: z.array(eventSchema).min(1),
});

const eventEvidenceSchema = z.object({
    schemaVersion: z.literal(ACTUAL_SALE_EVENT_EVIDENCE_VERSION),
    datasetId: z.string().min(1),
    generatedAt: z.string().datetime(),
    claimBoundary: z.literal("simulated-event-evidence"),
    cases: z.array(caseEvidenceSchema).length(3),
});

export type ActualSaleEventEvidence = z.infer<typeof eventEvidenceSchema>;

export const ACTUAL_SALE_EVENT_EVIDENCE = eventEvidenceSchema.parse({
    schemaVersion: ACTUAL_SALE_EVENT_EVIDENCE_VERSION,
    datasetId: ACTUAL_SALE_BASELINE_RESULT.datasetId,
    generatedAt: "2026-07-30T10:32:00.000Z",
    claimBoundary: "simulated-event-evidence",
    cases: [
        {
            caseId: "A",
            carId: "6679100bd8eddf89d9020346",
            rank: 1,
            events: [
                {
                    type: "presented",
                    occurredAt: "2026-07-30T10:25:00.000Z",
                    source: "synthetic-evaluation",
                },
                {
                    type: "interested",
                    occurredAt: "2026-07-30T10:26:00.000Z",
                    source: "synthetic-evaluation",
                },
                {
                    type: "booked",
                    occurredAt: "2026-07-30T10:27:00.000Z",
                    source: "synthetic-evaluation",
                },
            ],
        },
        {
            caseId: "B",
            carId: "667911a288d3ef7cac0cb312",
            rank: 2,
            events: [
                {
                    type: "presented",
                    occurredAt: "2026-07-30T10:28:00.000Z",
                    source: "synthetic-evaluation",
                },
                {
                    type: "interested",
                    occurredAt: "2026-07-30T10:29:00.000Z",
                    source: "synthetic-evaluation",
                },
            ],
        },
        {
            caseId: "C",
            carId: "667ba6298b692aae5a0ea8a6",
            rank: 3,
            events: [
                {
                    type: "presented",
                    occurredAt: "2026-07-30T10:30:00.000Z",
                    source: "synthetic-evaluation",
                },
            ],
        },
    ],
});

const requiredSequences = {
    A: ["presented", "interested", "booked"],
    B: ["presented", "interested"],
    C: ["presented"],
} as const;

export function validateActualSaleEventEvidence(
    evidence: ActualSaleEventEvidence
) {
    const baselineByCase = new Map(
        ACTUAL_SALE_BASELINE_RESULT.cohort.map((item) => [item.caseId, item])
    );
    const issues: string[] = [];

    for (const item of evidence.cases) {
        const baseline = baselineByCase.get(item.caseId);
        if (!baseline || baseline.carId !== item.carId) {
            issues.push(`${item.caseId}: carId does not match baseline`);
        }
        if (!baseline || baseline.rank !== item.rank) {
            issues.push(`${item.caseId}: rank does not match baseline`);
        }

        const types = item.events.map((event) => event.type);
        if (
            JSON.stringify(types) !==
            JSON.stringify(requiredSequences[item.caseId])
        ) {
            issues.push(`${item.caseId}: event sequence is invalid`);
        }

        const timestamps = item.events.map((event) =>
            Date.parse(event.occurredAt)
        );
        if (
            timestamps.some(
                (timestamp, index) =>
                    index > 0 && timestamp <= timestamps[index - 1]
            )
        ) {
            issues.push(`${item.caseId}: timestamps are not chronological`);
        }
        if (
            timestamps.some(
                (timestamp) =>
                    timestamp <=
                    Date.parse(ACTUAL_SALE_BASELINE_RESULT.checkedAt)
            )
        ) {
            issues.push(`${item.caseId}: event occurs before Sale baseline`);
        }
    }

    return {
        valid: issues.length === 0,
        issues,
        eventCount: evidence.cases.reduce(
            (total, item) => total + item.events.length,
            0
        ),
    };
}
