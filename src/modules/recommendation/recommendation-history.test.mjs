import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import { buildRecommendationHistoryEvents } from "./recommendation-history.ts";

function snapshot(searchId, searchedAt, rankingRevision = 1) {
    return {
        searchId,
        cycleId: "cycle-1",
        searchedAt,
        filteringRuleVersion: "filter-1",
        requestBody: {},
        rawCandidateCount: 0,
        candidates: [],
        rankings: [
            {
                rankingRevision,
                rankedAt: searchedAt,
                scoringRuleVersion: "ranking-1",
                weightSnapshot: {
                    inferredAt: searchedAt,
                    inferenceRuleVersion: "weight-1",
                    weights: [],
                    equalImportance: true,
                    evidence: [],
                },
                candidateScores: [],
            },
        ],
    };
}

test("restores persisted searches after the assistant turn that produced them", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.searchSnapshots = [
        snapshot("search-1", "2026-07-27T10:00:00.000Z"),
        snapshot("search-2", "2026-07-27T10:05:00.000Z"),
    ];
    const messages = [
        {
            id: "user-1",
            role: "user",
            createdAt: "2026-07-27T10:00:01.000Z",
        },
        {
            id: "assistant-1",
            role: "assistant",
            createdAt: "2026-07-27T10:00:02.000Z",
        },
        {
            id: "user-2",
            role: "user",
            createdAt: "2026-07-27T10:05:01.000Z",
        },
        {
            id: "assistant-2",
            role: "assistant",
            createdAt: "2026-07-27T10:05:02.000Z",
        },
    ];

    const events = buildRecommendationHistoryEvents({ messages, profile });

    assert.deepEqual(
        events.map((event) => [event.searchId, event.afterMessageId]),
        [
            ["search-1", "assistant-1"],
            ["search-2", "assistant-2"],
        ]
    );
});

test("restores archived and active cycles without duplicating a search id", () => {
    const profile = createDefaultRecommendationProfile();
    const old = snapshot("search-old", "2026-07-27T09:00:00.000Z");
    profile.cycleHistory = [
        {
            cycle: {
                ...profile.activeCycle,
                cycleId: "cycle-old",
                searchSnapshots: [old],
            },
            requirementSnapshot: {
                budgetMin: null,
                budgetMax: 500000,
                preferredBrands: [],
                avoidBrands: [],
                preferredBodyTypes: [],
                yearMin: null,
                yearMax: null,
                transmission: null,
                maxMileage: null,
            },
            closedAt: "2026-07-27T09:30:00.000Z",
            closeReason: "restart",
        },
    ];
    profile.activeCycle.searchSnapshots = [old];

    const events = buildRecommendationHistoryEvents({
        messages: [
            {
                id: "assistant-1",
                role: "assistant",
                createdAt: "2026-07-27T09:00:02.000Z",
            },
        ],
        profile,
    });

    assert.equal(events.length, 1);
    assert.equal(events[0].searchId, "search-old");
});
