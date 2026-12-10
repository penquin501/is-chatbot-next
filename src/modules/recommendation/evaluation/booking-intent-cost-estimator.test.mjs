import assert from "node:assert/strict";
import test from "node:test";

import {
    BOOKING_INTENT_FULL_COST_ESTIMATE,
    BOOKING_INTENT_FULL_HARD_LIMIT_THB,
    canStartPaidCall,
    estimateBookingIntentCost,
} from "./booking-intent-cost-estimator.ts";

test("estimates 72 calls from the preserved 18-call pilot", () => {
    assert.equal(BOOKING_INTENT_FULL_COST_ESTIMATE.historicalCalls, 18);
    assert.equal(
        BOOKING_INTENT_FULL_COST_ESTIMATE.estimatedTotalCostThb,
        8.40826
    );
    assert.equal(BOOKING_INTENT_FULL_COST_ESTIMATE.withinApprovedLimit, true);
    assert.equal(
        BOOKING_INTENT_FULL_COST_ESTIMATE.hardLimitThb,
        BOOKING_INTENT_FULL_HARD_LIMIT_THB
    );
});

test("groups only compatible booking-intent history", () => {
    const result = estimateBookingIntentCost({
        plannedCalls: 2,
        hardLimitThb: 10,
        history: [
            {
                experimentId: "compatible",
                provider: "openai",
                model: "model",
                task: "booking-intent",
                protocolVersion: "v1",
                calls: 2,
                inputTokens: 10,
                outputTokens: 10,
                totalCostThb: 1,
                summedLatencyMs: 100,
            },
        ],
    });
    assert.equal(result.meanCostPerCallThb, 0.5);
    assert.equal(result.estimatedTotalCostThb, 1);
    assert.equal(result.reservePerCallThb, 0.625);
});

test("prevents a paid call when its reserve would cross the ceiling", () => {
    assert.equal(
        canStartPaidCall({
            spentThb: 11.8,
            reservedNextCallThb: 0.25,
            hardLimitThb: 12,
        }),
        false
    );
    assert.equal(
        canStartPaidCall({
            spentThb: 11.7,
            reservedNextCallThb: 0.25,
            hardLimitThb: 12,
        }),
        true
    );
});
