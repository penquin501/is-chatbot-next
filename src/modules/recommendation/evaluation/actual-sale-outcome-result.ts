import { z } from "zod";

import { validateSaleChronology } from "./actual-sale-checker.ts";
import { ACTUAL_SALE_EVENT_EVIDENCE } from "./actual-sale-event-evidence.ts";

export const ACTUAL_SALE_OUTCOME_VERSION =
    "wp5-simulated-vehicle-sale-outcome-v1";

const outcomeItemSchema = z.object({
    caseId: z.enum(["A", "B", "C", "D"]),
    carId: z.string().min(1),
    found: z.boolean(),
    sold: z.boolean(),
    soldAt: z.string().datetime().nullable(),
    soldPrice: z.number().positive().nullable(),
    evidenceAt: z.string().datetime().nullable(),
    chronology: z.enum([
        "eligible",
        "not_sold",
        "sold_time_unverified",
        "unmatched",
        "chronology_failure",
    ]),
});

type OutcomeCaseId = z.infer<typeof outcomeItemSchema>["caseId"];

const outcomeSchema = z.object({
    schemaVersion: z.literal(ACTUAL_SALE_OUTCOME_VERSION),
    claimLabel: z.literal("Simulated Vehicle Sale Outcome"),
    checkedAt: z.string().datetime(),
    mutationEndpoint: z.literal(
        "POST /api/public/dealer-customers/:saleStatusId"
    ),
    soldStatusId: z.literal(8),
    items: z.array(outcomeItemSchema).length(4),
});

const evidenceByCase = new Map<OutcomeCaseId, string | null>(
    ACTUAL_SALE_EVENT_EVIDENCE.cases.map((item) => [
        item.caseId,
        item.events.at(-1)?.occurredAt ?? null,
    ] as const)
);

const rawItems = [
    {
        caseId: "A",
        carId: "6679100bd8eddf89d9020346",
        found: true,
        sold: true,
        soldAt: "2026-07-30T12:17:57.020Z",
        soldPrice: 419000,
    },
    {
        caseId: "B",
        carId: "667911a288d3ef7cac0cb312",
        found: true,
        sold: true,
        soldAt: "2026-07-30T12:17:57.036Z",
        soldPrice: 459000,
    },
    {
        caseId: "C",
        carId: "667ba6298b692aae5a0ea8a6",
        found: true,
        sold: false,
        soldAt: null,
        soldPrice: null,
    },
    {
        caseId: "D",
        carId: "CAR-99999",
        found: false,
        sold: false,
        soldAt: null,
        soldPrice: null,
    },
] as const;

export const ACTUAL_SALE_OUTCOME_RESULT = outcomeSchema.parse({
    schemaVersion: ACTUAL_SALE_OUTCOME_VERSION,
    claimLabel: "Simulated Vehicle Sale Outcome",
    checkedAt: "2026-07-30T12:17:57.064Z",
    mutationEndpoint: "POST /api/public/dealer-customers/:saleStatusId",
    soldStatusId: 8,
    items: rawItems.map((item) => {
        const evidenceAt = evidenceByCase.get(item.caseId) ?? null;
        return {
            ...item,
            evidenceAt,
            chronology: validateSaleChronology({
                result: {
                    carId: item.carId,
                    found: item.found,
                    sold: item.sold,
                    ...(item.soldAt ? { soldAt: item.soldAt } : {}),
                    ...(item.soldPrice ? { soldPrice: item.soldPrice } : {}),
                },
                evidenceAt,
            }),
        };
    }),
});
