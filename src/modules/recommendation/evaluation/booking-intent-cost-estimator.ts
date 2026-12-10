export const BOOKING_INTENT_COST_ESTIMATOR_VERSION =
    "booking-intent-cost-estimator-v1";
export const BOOKING_INTENT_FULL_PLANNED_CALLS = 72;
export const BOOKING_INTENT_FULL_HARD_LIMIT_THB = 12;

export type HistoricalCostRun = {
    experimentId: string;
    provider: string;
    model: string;
    task: "booking-intent";
    protocolVersion: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    totalCostThb: number;
    summedLatencyMs: number;
};

export const BOOKING_INTENT_PILOT_COST_HISTORY: HistoricalCostRun[] = [
    {
        experimentId: "wp5-booking-intent-pilot-v1-live",
        provider: "openai",
        model: "gpt-5.6-luna",
        task: "booking-intent",
        protocolVersion: "wp5-booking-intent-contract-v1",
        calls: 18,
        inputTokens: 13_169,
        outputTokens: 7_815,
        totalCostThb: 2.102065,
        summedLatencyMs: 60_132,
    },
];

export function estimateBookingIntentCost(params: {
    history: HistoricalCostRun[];
    plannedCalls: number;
    hardLimitThb: number;
}) {
    if (!Number.isInteger(params.plannedCalls) || params.plannedCalls <= 0) {
        throw new Error("plannedCalls must be a positive integer");
    }
    if (!Number.isFinite(params.hardLimitThb) || params.hardLimitThb <= 0) {
        throw new Error("hardLimitThb must be positive");
    }
    const usable = params.history.filter(
        (run) =>
            run.task === "booking-intent" &&
            run.calls > 0 &&
            Number.isFinite(run.totalCostThb) &&
            run.totalCostThb >= 0
    );
    if (usable.length === 0) {
        throw new Error("Booking Intent cost history is required");
    }
    const totalCalls = usable.reduce((sum, run) => sum + run.calls, 0);
    const totalCostThb = usable.reduce(
        (sum, run) => sum + run.totalCostThb,
        0
    );
    const meanCostPerCallThb = totalCostThb / totalCalls;
    const estimatedTotalCostThb =
        meanCostPerCallThb * params.plannedCalls;
    const reservePerCallThb = meanCostPerCallThb * 1.25;

    return {
        schemaVersion: BOOKING_INTENT_COST_ESTIMATOR_VERSION,
        sourceExperimentIds: usable.map((run) => run.experimentId),
        historicalCalls: totalCalls,
        historicalCostThb: totalCostThb,
        meanCostPerCallThb,
        plannedCalls: params.plannedCalls,
        estimatedTotalCostThb,
        reservePerCallThb,
        hardLimitThb: params.hardLimitThb,
        withinApprovedLimit:
            estimatedTotalCostThb <= params.hardLimitThb,
    } as const;
}

export const BOOKING_INTENT_FULL_COST_ESTIMATE =
    estimateBookingIntentCost({
        history: BOOKING_INTENT_PILOT_COST_HISTORY,
        plannedCalls: BOOKING_INTENT_FULL_PLANNED_CALLS,
        hardLimitThb: BOOKING_INTENT_FULL_HARD_LIMIT_THB,
    });

export function canStartPaidCall(params: {
    spentThb: number;
    reservedNextCallThb: number;
    hardLimitThb: number;
}) {
    return (
        params.spentThb >= 0 &&
        params.reservedNextCallThb >= 0 &&
        params.spentThb + params.reservedNextCallThb <=
            params.hardLimitThb
    );
}
