import assert from "node:assert/strict";
import test from "node:test";

import {
    buildRealInventorySearchProfile,
    captureRealInventoryDataset,
} from "./real-inventory-exposure.ts";
import {
    buildBookingIntentScheduleFromRealInventory,
} from "./booking-intent-runner.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

const capturedAt = "2026-07-30T10:00:00.000Z";

test("maps locked synthetic requirements without calling a model", () => {
    const source = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (profile) => profile.id === "SP-S-01"
    );
    assert.ok(source);
    const profile = buildRealInventorySearchProfile(source, capturedAt);
    assert.equal(profile.budgetMax, 500000);
    assert.deepEqual(profile.preferredBrands, ["toyota"]);
    assert.deepEqual(profile.preferredBodyTypes, ["sedan"]);
    assert.equal(profile.transmission, "auto");
    assert.equal(profile.activeCycle.cycleId, "real-inventory-sp-s-01");
    assert.ok(
        profile.activeCycle.mustHave.some(
            (constraint) => constraint.factor === "budget"
        )
    );
});

test("captures once and creates a real-id exposure with missing mileage", async () => {
    const source = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (profile) => profile.id === "SP-S-01"
    );
    assert.ok(source);
    let calls = 0;
    const result = await captureRealInventoryDataset({
        profiles: [source],
        datasetId: "dataset-1",
        capturedAt,
        async search(params) {
            calls += 1;
            return {
                profile: params.profile,
                groups: {
                    eligible: [],
                    excluded: [],
                    needsVerification: [],
                    all: [],
                },
                snapshot: {
                    searchId: "search-1",
                    cycleId: "real-inventory-sp-s-01",
                    searchedAt: capturedAt,
                    filteringRuleVersion: "test-filter",
                    requestBody: { traceId: "trace-1" },
                    rawCandidateCount: 3,
                    candidates: ["real-1", "real-2", "real-3"].map(
                        (vehicleId, index) => ({
                            vehicleId,
                            status: "eligible",
                            facts: {
                                carId: vehicleId,
                                title: `Car ${index + 1}`,
                                price: 300000 + index * 10000,
                                year: 2020 + index,
                                mileageKm: index === 1 ? null : 20000 + index,
                                bodyType: "sedan",
                                brand: "Toyota",
                                model: `Model ${index + 1}`,
                                fuel: null,
                                transmission: "automatic",
                                features: [],
                                highlights: [],
                            },
                            decisions: [],
                        })
                    ),
                    rankings: [{
                        rankingRevision: 1,
                        rankedAt: capturedAt,
                        scoringRuleVersion: "test-ranking",
                        weightSnapshot: {
                            mode: "equal_weight",
                            weights: [],
                            unsupportedFactors: [],
                            fallbackReason: null,
                            modelMetadata: {
                                provider: "deterministic",
                                model: "none",
                                promptVersion: "none",
                            },
                        },
                        candidateScores: ["real-1", "real-2", "real-3"].map(
                            (vehicleId, index) => ({
                                vehicleId,
                                rank: index + 1,
                                previousRank: null,
                                totalScore: 1 - index / 10,
                                rankingStatus: "ranked",
                                factorScores: [],
                                missingFactors: [],
                            })
                        ),
                    }],
                },
            };
        },
    });
    assert.equal(calls, 1);
    assert.equal(result.entries[0].status, "ready");
    assert.deepEqual(
        result.entries[0].exposure?.candidates.map(
            (candidate) => candidate.vehicleId
        ),
        ["real-1", "real-2", "real-3"]
    );
    assert.equal(
        result.entries[0].exposure?.candidates[1].criticalFacts[1].status,
        "missing"
    );
});

test("reuses one captured exposure across all personalization conditions", () => {
    const profiles = ["SP-S-01", "SP-C-06", "SP-H-03", "SP-R-02", "SP-R-03", "SP-C-05"];
    const entries = profiles.map((profileId) => ({
        profileId,
        status: "ready",
        capturedAt,
        apiTraceId: `trace-${profileId}`,
        rawCandidateCount: 3,
        error: null,
        exposure: {
            exposureId: `exposure-${profileId}`,
            cycleId: `cycle-${profileId}`,
            shownAt: capturedAt,
            eligible: true,
            candidates: [1, 2, 3].map((rank) => ({
                vehicleId: `${profileId}-real-${rank}`,
                displayedRank: rank,
                mustHaveChecks: [{
                    key: "fit",
                    status: "pass",
                    evidence: "ผ่าน",
                }],
                criticalFacts: [{
                    key: "price",
                    status: "known",
                    evidence: "มีราคา",
                }],
                preferenceEvidence: [`rank_${rank}`],
            })),
        },
    }));
    const schedule = buildBookingIntentScheduleFromRealInventory({
        schemaVersion: "wp5-real-inventory-exposure-v1",
        datasetId: "dataset-parity",
        capturedAt,
        source: "car-api",
        entries,
    });
    for (const profileId of profiles) {
        const runs = schedule.filter((run) => run.profileId === profileId);
        assert.equal(runs.length, 3);
        assert.equal(
            new Set(runs.map((run) => JSON.stringify(run.exposure))).size,
            1
        );
    }
});
