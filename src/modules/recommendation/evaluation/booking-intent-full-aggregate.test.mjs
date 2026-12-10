import assert from "node:assert/strict";
import test from "node:test";

import { aggregateBookingIntentFullResults } from "./booking-intent-full-aggregate.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

const CONDITIONS = [
    "no-personalization",
    "current-profile",
    "profile-and-memory",
];

function buildCells(overrides = {}) {
    const cells = [];
    for (const profile of SYNTHETIC_PROFILE_DATASET.profiles) {
        for (const conditionId of CONDITIONS) {
            const key = `${profile.id}:${conditionId}`;
            cells.push(
                overrides[key] ?? {
                    profileId: profile.id,
                    conditionId,
                    status: "completed",
                    candidateRanks: { "car-1": 1, "car-2": 2, "car-3": 3 },
                    decisions: [
                        { vehicleId: "car-1", decision: "interested" },
                        { vehicleId: "car-2", decision: "not_interested" },
                        { vehicleId: "car-3", decision: "not_interested" },
                    ],
                }
            );
        }
    }
    return cells;
}

test("requires exactly 72 cells across 24 profiles", () => {
    const cells = buildCells().slice(0, 71);
    assert.throws(
        () => aggregateBookingIntentFullResults(cells),
        /exactly 72 cells/
    );
});

test("excludes non-completed cells from the conversion denominator and reports them", () => {
    const key = "SP-H-03:current-profile";
    const cells = buildCells({
        [key]: {
            profileId: "SP-H-03",
            conditionId: "current-profile",
            status: "quality_failure",
            candidateRanks: { "car-1": 1, "car-2": 2, "car-3": 3 },
            decisions: null,
        },
    });
    const aggregate = aggregateBookingIntentFullResults(cells);
    assert.equal(aggregate.completedCells, 71);
    assert.deepEqual(aggregate.excludedCells, [
        {
            profileId: "SP-H-03",
            conditionId: "current-profile",
            status: "quality_failure",
        },
    ]);
    const currentProfile = aggregate.conditions.find(
        (c) => c.conditionId === "current-profile"
    );
    assert.equal(currentProfile.eligibleCycles, 23);
});

test("computes Gross/Active Booking Conversion, rank-1 and mean rank from real decisions", () => {
    const cells = buildCells({
        "SP-S-01:no-personalization": {
            profileId: "SP-S-01",
            conditionId: "no-personalization",
            status: "completed",
            candidateRanks: { "car-1": 1, "car-2": 2, "car-3": 3 },
            decisions: [
                { vehicleId: "car-1", decision: "booked" },
                { vehicleId: "car-2", decision: "interested" },
                { vehicleId: "car-3", decision: "not_interested" },
            ],
        },
        "SP-S-02:no-personalization": {
            profileId: "SP-S-02",
            conditionId: "no-personalization",
            status: "completed",
            candidateRanks: { "car-1": 1, "car-2": 2, "car-3": 3 },
            decisions: [
                { vehicleId: "car-1", decision: "not_interested" },
                { vehicleId: "car-2", decision: "booked" },
                { vehicleId: "car-3", decision: "not_interested" },
            ],
        },
    });
    const aggregate = aggregateBookingIntentFullResults(cells);
    const noPersonalization = aggregate.conditions.find(
        (c) => c.conditionId === "no-personalization"
    );
    assert.equal(noPersonalization.eligibleCycles, 24);
    assert.equal(noPersonalization.booked, 2);
    assert.equal(noPersonalization.activeBookingConversionRate, ratio(2, 24));
    assert.equal(noPersonalization.grossBookingConversionRate, ratio(2, 24));
    assert.equal(noPersonalization.bookingAtRank1Rate, 0.5);
    assert.equal(noPersonalization.meanBookedRank, 1.5);
    assert.equal(noPersonalization.unattributedBookingCount, 0);
});

test("flags a profile as changed by personalization only when all three conditions completed and differ", () => {
    const cells = buildCells({
        "SP-R-02:profile-and-memory": {
            profileId: "SP-R-02",
            conditionId: "profile-and-memory",
            status: "completed",
            candidateRanks: { "car-1": 1, "car-2": 2, "car-3": 3 },
            decisions: [
                { vehicleId: "car-1", decision: "booked" },
                { vehicleId: "car-2", decision: "not_interested" },
                { vehicleId: "car-3", decision: "not_interested" },
            ],
        },
    });
    const aggregate = aggregateBookingIntentFullResults(cells);
    const profile = aggregate.profiles.find((p) => p.profileId === "SP-R-02");
    assert.equal(profile.complete, true);
    assert.equal(profile.changedByPersonalization, true);

    const unchanged = aggregate.profiles.find((p) => p.profileId === "SP-S-01");
    assert.equal(unchanged.changedByPersonalization, false);
});

function ratio(numerator, denominator) {
    return Math.round((numerator / denominator) * 10_000) / 10_000;
}
