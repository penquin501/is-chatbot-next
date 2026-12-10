import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import { compareRankingModels } from "./model-comparison.ts";

const candidates = [
    {
        vehicleId: "budget-fit",
        status: "eligible",
        facts: {
            carId: "budget-fit",
            title: "Budget fit",
            price: 500000,
            year: 2020,
            mileageKm: 80000,
            bodyType: "sedan",
            brand: "Honda",
            model: "Civic",
            fuel: null,
            transmission: "automatic",
            features: [],
            highlights: [],
        },
        decisions: [],
    },
    {
        vehicleId: "low-mileage",
        status: "eligible",
        facts: {
            carId: "low-mileage",
            title: "Low mileage",
            price: 350000,
            year: 2020,
            mileageKm: 10000,
            bodyType: "sedan",
            brand: "Toyota",
            model: "Altis",
            fuel: null,
            transmission: "automatic",
            features: [],
            highlights: [],
        },
        decisions: [],
    },
];

function provider(model, factor) {
    return {
        provider: "mock",
        model,
        infer: async () => [
            {
                factor,
                rawWeight: 1,
                status: "explicit",
                evidenceMessageIds: ["m1"],
                reason: "mock evidence",
            },
        ],
    };
}

test("compares mock models with the exact same candidate snapshot", async () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-1";
    profile.activeCycle.budget.target = 500000;
    profile.budgetMax = 500000;
    const searchSnapshot = {
        searchId: "search-1",
        cycleId: "cycle-1",
        searchedAt: "2026-07-24T00:00:00.000Z",
        filteringRuleVersion: "test",
        requestBody: {},
        rawCandidateCount: 2,
        candidates,
        rankings: [],
    };
    let tick = 0;
    const result = await compareRankingModels({
        providers: [provider("price-model", "price"), provider("mileage-model", "mileage")],
        conversation: [{ messageId: "m1", text: "ราคาและเลขไมล์สำคัญ" }],
        profile,
        searchSnapshot,
        rankedAt: "2026-07-24T01:00:00.000Z",
        nowMs: () => ++tick,
    });

    assert.equal(result.runs.length, 2);
    assert.equal(result.runs[0].ranking.candidateScores.length, 2);
    assert.notEqual(
        result.runs[0].ranking.candidateScores[0].vehicleId,
        result.runs[1].ranking.candidateScores[0].vehicleId
    );
    assert.equal(result.agreements[0].topOneAgreement, false);
});

test("isolates a failed provider without discarding successful comparisons", async () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.budget.target = 500000;
    const result = await compareRankingModels({
        providers: [
            provider("working", "price"),
            {
                provider: "mock",
                model: "failed",
                infer: async () => {
                    throw new Error("mock failure");
                },
            },
        ],
        conversation: [{ messageId: "m1", text: "ราคา" }],
        profile,
        searchSnapshot: {
            searchId: "search-1",
            cycleId: "cycle-1",
            searchedAt: "2026-07-24T00:00:00.000Z",
            filteringRuleVersion: "test",
            requestBody: {},
            rawCandidateCount: 2,
            candidates,
            rankings: [],
        },
        rankedAt: "2026-07-24T01:00:00.000Z",
    });

    assert.equal(result.runs[0].status, "completed");
    assert.equal(result.runs[1].status, "failed");
    assert.match(result.runs[1].error, /mock failure/);
});
