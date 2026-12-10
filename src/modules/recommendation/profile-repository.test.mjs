import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import { RecommendationProfileRepository } from "./profile-repository.ts";

function row(overrides = {}) {
    return {
        session_id: "session-1",
        user_id: "user-1",
        current_profile: {},
        last_extracted_profile: {},
        is_valid: true,
        errors: [],
        created_at: "2026-07-24T00:00:00.000Z",
        updated_at: "2026-07-24T00:00:00.000Z",
        ...overrides,
    };
}

test("loads a legacy flat row through the canonical adapter without writing", async () => {
    const calls = [];
    const database = {
        async query(text, values) {
            calls.push({ text, values });
            return {
                rows: [
                    row({
                        current_profile: {
                            budgetMax: 500000,
                            preferredBrands: ["honda"],
                        },
                    }),
                ],
            };
        },
    };
    const repository = new RecommendationProfileRepository(database);

    const stored = await repository.findBySessionId("session-1");

    assert.equal(calls.length, 1);
    assert.match(calls[0].text, /^\s*SELECT/);
    assert.equal(stored.currentProfile.budgetMax, 500000);
    assert.deepEqual(stored.currentProfile.preferredBrands, ["honda"]);
    assert.equal(stored.currentProfile.activeCycle.status, "idle");
    assert.deepEqual(stored.currentProfile.cycleHistory, []);
});

test("falls back only missing or malformed nested scopes", async () => {
    const database = {
        async query() {
            return {
                rows: [
                    row({
                        current_profile: {
                            budgetMax: 450000,
                            activeCycle: { budget: { maximum: "unknown" } },
                            cycleHistory: "broken",
                        },
                    }),
                ],
            };
        },
    };
    const repository = new RecommendationProfileRepository(database);

    const stored = await repository.findBySessionId("session-1");

    assert.equal(stored.currentProfile.budgetMax, 450000);
    assert.equal(stored.currentProfile.activeCycle.budget.maximum, null);
    assert.deepEqual(stored.currentProfile.cycleHistory, []);
});

test("saves the complete active cycle and history in one statement", async () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-current";
    profile.activeCycle.status = "collecting";
    profile.cycleHistory.push({
        cycle: {
            ...createDefaultRecommendationProfile().activeCycle,
            cycleId: "cycle-old",
            status: "closed",
        },
        requirementSnapshot: {
            budgetMin: null,
            budgetMax: 500000,
            preferredBrands: ["honda"],
            avoidBrands: [],
            preferredBodyTypes: [],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
        closedAt: "2026-07-24T00:00:00.000Z",
        closeReason: null,
    });
    const database = {
        async query(text, values) {
            const saved = JSON.parse(values[2]);
            return { rows: [row({ current_profile: saved })] };
        },
    };
    const repository = new RecommendationProfileRepository(database);

    const stored = await repository.save({
        sessionId: "session-1",
        userId: "user-1",
        currentProfile: profile,
        lastExtractedProfile: createDefaultRecommendationProfile(),
        isValid: true,
        errors: [],
    });

    assert.equal(stored.currentProfile.activeCycle.cycleId, "cycle-current");
    assert.equal(stored.currentProfile.cycleHistory[0].cycle.cycleId, "cycle-old");
});

test("invalid persistence explicitly preserves the stored valid profile", async () => {
    let capturedSql = "";
    const valid = createDefaultRecommendationProfile();
    valid.budgetMax = 500000;
    const database = {
        async query(text) {
            capturedSql = text;
            return {
                rows: [
                    row({
                        current_profile: valid,
                        is_valid: false,
                        errors: ["invalid budget"],
                    }),
                ],
            };
        },
    };
    const repository = new RecommendationProfileRepository(database);

    const stored = await repository.save({
        sessionId: "session-1",
        userId: "user-1",
        currentProfile: createDefaultRecommendationProfile(),
        lastExtractedProfile: createDefaultRecommendationProfile(),
        isValid: false,
        errors: ["invalid budget"],
    });

    assert.match(
        capturedSql,
        /WHEN EXCLUDED\.is_valid THEN EXCLUDED\.current_profile/
    );
    assert.equal(stored.currentProfile.budgetMax, 500000);
    assert.deepEqual(stored.errors, ["invalid budget"]);
});

test("returns null when a session has no persisted profile", async () => {
    const repository = new RecommendationProfileRepository({
        async query() {
            return { rows: [] };
        },
    });

    assert.equal(await repository.findBySessionId("missing"), null);
});
