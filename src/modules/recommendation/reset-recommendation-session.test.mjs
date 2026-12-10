import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    RecommendationResetError,
    resetRecommendationSession,
} from "./reset-recommendation-session.ts";

function databaseRow(profile) {
    return {
        session_id: "session-1",
        user_id: "user-1",
        current_profile: profile,
        last_extracted_profile: {},
        is_valid: true,
        errors: [],
        created_at: "2026-07-26T00:00:00.000Z",
        updated_at: "2026-07-26T00:00:00.000Z",
    };
}

function fakePool(handler) {
    const calls = [];
    const client = {
        async query(text, values = []) {
            const normalized = text.trim().replace(/\s+/g, " ");
            calls.push({ text: normalized, values });
            return handler(normalized, values);
        },
        release() {
            calls.push({ text: "RELEASE", values: [] });
        },
    };
    return {
        calls,
        pool: {
            async connect() {
                return client;
            },
        },
    };
}

function restartedProfile() {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-new";
    profile.activeCycle.status = "collecting";
    return profile;
}

test("resets profile, summary, and embedding in one transaction", async () => {
    const profile = restartedProfile();
    const { pool, calls } = fakePool(async (sql) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.startsWith("SELECT user_id"))
            return { rows: [{ user_id: "user-1" }] };
        if (sql.startsWith("INSERT INTO chat_recommendation_profiles"))
            return { rows: [databaseRow(profile)] };
        if (sql.startsWith("UPDATE chat_sessions SET summary"))
            return { rows: [{ id: "session-1" }], rowCount: 1 };
        if (sql.startsWith("SELECT to_regclass"))
            return { rows: [{ table_name: "profile_embeddings" }] };
        if (sql.startsWith("DELETE FROM profile_embeddings"))
            return { rows: [], rowCount: 1 };
        throw new Error(`unexpected query: ${sql}`);
    });

    const stored = await resetRecommendationSession({
        pool,
        sessionId: "session-1",
        userId: "user-1",
        restartedProfile: profile,
        lastExtractedProfile: createDefaultRecommendationProfile(),
    });

    assert.equal(stored.currentProfile.activeCycle.cycleId, "cycle-new");
    assert.ok(calls.some((call) => call.text === "COMMIT"));
    assert.ok(
        calls.some((call) =>
            call.text.startsWith("DELETE FROM profile_embeddings")
        )
    );
    assert.equal(calls.at(-1).text, "RELEASE");
});

test("rolls back the profile when embedding deletion fails", async () => {
    const profile = restartedProfile();
    const { pool, calls } = fakePool(async (sql) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.startsWith("SELECT user_id"))
            return { rows: [{ user_id: "user-1" }] };
        if (sql.startsWith("INSERT INTO chat_recommendation_profiles"))
            return { rows: [databaseRow(profile)] };
        if (sql.startsWith("UPDATE chat_sessions SET summary"))
            return { rows: [{ id: "session-1" }], rowCount: 1 };
        if (sql.startsWith("SELECT to_regclass"))
            return { rows: [{ table_name: "profile_embeddings" }] };
        if (sql.startsWith("DELETE FROM profile_embeddings"))
            throw new Error("delete failed");
        throw new Error(`unexpected query: ${sql}`);
    });

    await assert.rejects(
        () =>
            resetRecommendationSession({
                pool,
                sessionId: "session-1",
                userId: "user-1",
                restartedProfile: profile,
                lastExtractedProfile: createDefaultRecommendationProfile(),
            }),
        /delete failed/
    );
    assert.ok(calls.some((call) => call.text === "ROLLBACK"));
    assert.equal(calls.some((call) => call.text === "COMMIT"), false);
});

test("rejects another user's session before changing profile data", async () => {
    const { pool, calls } = fakePool(async (sql) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.startsWith("SELECT user_id"))
            return { rows: [{ user_id: "another-user" }] };
        throw new Error(`unexpected query: ${sql}`);
    });

    await assert.rejects(
        () =>
            resetRecommendationSession({
                pool,
                sessionId: "session-1",
                userId: "user-1",
                restartedProfile: restartedProfile(),
                lastExtractedProfile: createDefaultRecommendationProfile(),
            }),
        RecommendationResetError
    );
    assert.equal(
        calls.some((call) =>
            call.text.startsWith("INSERT INTO chat_recommendation_profiles")
        ),
        false
    );
    assert.ok(calls.some((call) => call.text === "ROLLBACK"));
});

test("succeeds when the optional embedding table is not installed", async () => {
    const profile = restartedProfile();
    const { pool, calls } = fakePool(async (sql) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.startsWith("SELECT user_id"))
            return { rows: [{ user_id: "user-1" }] };
        if (sql.startsWith("INSERT INTO chat_recommendation_profiles"))
            return { rows: [databaseRow(profile)] };
        if (sql.startsWith("UPDATE chat_sessions SET summary"))
            return { rows: [{ id: "session-1" }], rowCount: 1 };
        if (sql.startsWith("SELECT to_regclass"))
            return { rows: [{ table_name: null }] };
        throw new Error(`unexpected query: ${sql}`);
    });

    await resetRecommendationSession({
        pool,
        sessionId: "session-1",
        userId: "user-1",
        restartedProfile: profile,
        lastExtractedProfile: createDefaultRecommendationProfile(),
    });

    assert.equal(
        calls.some((call) =>
            call.text.startsWith("DELETE FROM profile_embeddings")
        ),
        false
    );
    assert.ok(calls.some((call) => call.text === "COMMIT"));
});
