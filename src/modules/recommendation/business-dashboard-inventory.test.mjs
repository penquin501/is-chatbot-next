import assert from "node:assert/strict";
import test from "node:test";

import { recordRecommendationPresentedEvents } from "./business-dashboard-inventory.ts";

const facts = (carId, price) => ({
    carId,
    saleStatusId: 1,
    saleStatusName: "available",
    title: `Car ${carId}`,
    price,
    year: 2020,
    mileageKm: 20000,
    bodyType: "sedan",
    brand: "TOYOTA",
    model: "YARIS",
    fuel: "gasoline",
    transmission: "auto",
    features: [],
    highlights: [],
});

test("records only ranked presented vehicles with snapshot identity and rank", async () => {
    const calls = [];
    const database = { query: async (text, values) => calls.push({ text, values }) };
    const snapshot = {
        searchId: "search-1",
        cycleId: "cycle-1",
        scenarioId: null,
        searchedAt: "2026-11-12T00:00:00.000Z",
        filteringRuleVersion: "filter-v1",
        requestBody: {},
        rawCandidateCount: 2,
        candidates: [
            { vehicleId: "car-1", status: "eligible", facts: facts("car-1", 500000), decisions: [] },
            { vehicleId: "car-2", status: "eligible", facts: facts("car-2", 600000), decisions: [] },
        ],
        rankings: [{
            rankingRevision: 3,
            rankedAt: "2026-11-12T00:00:00.000Z",
            scoringRuleVersion: "rank-v1",
            weightSnapshot: { mode: "personalized", weights: [], unsupportedFactors: [], fallbackReason: null, modelMetadata: { provider: "test", model: "test", promptVersion: "test" } },
            candidateScores: [
                { vehicleId: "car-1", rank: 1, previousRank: null, totalScore: 1, rankingStatus: "ranked", factorScores: [], missingFactors: [] },
                { vehicleId: "car-2", rank: null, previousRank: null, totalScore: null, rankingStatus: "needs_verification", factorScores: [], missingFactors: [] },
            ],
        }],
    };

    await recordRecommendationPresentedEvents(database, snapshot, "session-1");

    assert.equal(calls.length, 1);
    assert.match(calls[0].values[0], /presentation:search-1:3:car-1/);
    assert.equal(calls[0].values[1], "session-1");
    assert.equal(calls[0].values[2], "cycle-1");
    assert.equal(calls[0].values[3], "car-1");
    assert.equal(calls[0].values[4], "search-1");
    assert.equal(calls[0].values[7], 500000);
    assert.match(calls[0].values[9], /"rank":1/);
    assert.match(calls[0].text, /ON CONFLICT \(event_key\) DO NOTHING/);
});

test("does not write presented events when there is no ranking snapshot", async () => {
    const calls = [];
    const database = { query: async (...args) => calls.push(args) };
    await recordRecommendationPresentedEvents(database, {
        searchId: "search-empty",
        cycleId: "cycle-empty",
        searchedAt: "2026-11-12T00:00:00.000Z",
        filteringRuleVersion: "filter-v1",
        requestBody: {},
        rawCandidateCount: 0,
        candidates: [],
        rankings: [],
    }, "session-empty");
    assert.equal(calls.length, 0);
});
