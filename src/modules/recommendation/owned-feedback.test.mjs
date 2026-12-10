import assert from "node:assert/strict";
import test from "node:test";

import {
    buildSearchFeedbackSnapshot,
    FeedbackSearchNotFoundError,
    saveOwnedRecommendationFeedback,
} from "./owned-feedback.ts";
import { OwnedSessionNotFoundError } from "./session-access-policy.ts";

function fakePool(rows) {
    const calls = [];
    return {
        calls,
        pool: {
            async connect() {
                return {
                    async query(text, values) {
                        calls.push({
                            sql: text.trim().replace(/\s+/g, " "),
                            values,
                        });
                        return { rows };
                    },
                    release() {
                        calls.push({ sql: "RELEASE", values: [] });
                    },
                };
            },
        },
    };
}

const feedback = {
    sessionId: "session-1",
    userId: "user-1",
    targetType: "car",
    targetId: "car-1",
    vote: "up",
    selected: null,
};

test("writes feedback only through an owner-scoped insert", async () => {
    const { pool, calls } = fakePool([{ session_id: "session-1" }]);

    await saveOwnedRecommendationFeedback(pool, feedback);

    assert.match(
        calls[0].sql,
        /WHERE id = \$1 AND user_id = \$2/
    );
    assert.deepEqual(calls[0].values, [
        "session-1",
        "user-1",
        "car",
        "car-1",
        "up",
        null,
        null,
    ]);
});

test("returns not found when the session is missing or non-owned", async () => {
    const { pool } = fakePool([]);

    await assert.rejects(
        () => saveOwnedRecommendationFeedback(pool, feedback),
        OwnedSessionNotFoundError
    );
});

test("builds a server-owned reject-all snapshot from the requested search", () => {
    const snapshot = buildSearchFeedbackSnapshot(
        {
            budgetMin: null,
            budgetMax: 600000,
            preferredBrands: ["honda"],
            avoidBrands: [],
            preferredBodyTypes: ["sedan"],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
            activeCycle: {
                searchSnapshots: [
                    {
                        searchId: "search-1",
                        cycleId: "cycle-1",
                        searchedAt: "2026-08-26T08:00:00.000Z",
                        filteringRuleVersion: "filter-v1",
                        requestBody: {
                            profile: {
                                budgetMax: 600000,
                                requiredBrands: ["honda"],
                            },
                        },
                        rawCandidateCount: 5,
                        candidates: [],
                        rankings: [
                            {
                                rankingRevision: 1,
                                rankedAt: "2026-08-26T08:00:01.000Z",
                                scoringRuleVersion: "score-v1",
                                weightSnapshot: {
                                    mode: "equal",
                                    weights: [],
                                    unsupportedFactors: [],
                                    fallbackReason: null,
                                    modelMetadata: {
                                        provider: "test",
                                        model: "test",
                                        promptVersion: "test",
                                    },
                                },
                                candidateScores: [
                                    { vehicleId: "car-1", rank: 1 },
                                    { vehicleId: "car-2", rank: 2 },
                                    { vehicleId: "car-3", rank: null },
                                ],
                            },
                        ],
                    },
                ],
            },
        },
        "search-1"
    );

    assert.deepEqual(snapshot, {
        contractVersion: "dashboard-a-v1",
        source: "chat_ui",
        searchId: "search-1",
        cycleId: "cycle-1",
        searchedAt: "2026-08-26T08:00:00.000Z",
        criteria: {
            budgetMax: 600000,
            requiredBrands: ["honda"],
        },
        rawCandidateCount: 5,
        presentedCandidateCount: 2,
    });
});

test("rejects a search id that was not presented in the session", () => {
    assert.throws(
        () =>
            buildSearchFeedbackSnapshot(
                {
                    budgetMin: null,
                    budgetMax: null,
                    preferredBrands: [],
                    avoidBrands: [],
                    preferredBodyTypes: [],
                    yearMin: null,
                    yearMax: null,
                    transmission: null,
                    maxMileage: null,
                },
                "missing-search"
            ),
        FeedbackSearchNotFoundError
    );
});
