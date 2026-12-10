import assert from "node:assert/strict";

import { Pool } from "pg";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import { RecommendationProfileRepository } from "./profile-repository.ts";

const requiredEnvironment = [
    "PG_HOST",
    "PG_PORT",
    "PG_USER",
    "PG_PASSWORD",
    "PG_DATABASE",
];

const missingEnvironment = requiredEnvironment.filter(
    (name) => !process.env[name]
);
if (missingEnvironment.length > 0) {
    throw new Error(
        `Missing database environment: ${missingEnvironment.join(", ")}`
    );
}

const pool = new Pool({
    host: process.env.PG_HOST,
    port: Number(process.env.PG_PORT),
    user: process.env.PG_USER,
    password: process.env.PG_PASSWORD,
    database: process.env.PG_DATABASE,
    ssl:
        process.env.PG_SSL === "false"
            ? false
            : { rejectUnauthorized: false },
    max: 1,
    connectionTimeoutMillis: 5000,
});

const client = await pool.connect();
let sessionId = null;

try {
    await client.query("BEGIN");
    const sessionResult = await client.query(
        `
        INSERT INTO chat_sessions (title, user_id)
        VALUES ($1, NULL)
        RETURNING id
        `,
        ["WP1A profile repository rollback test"]
    );
    sessionId = sessionResult.rows[0].id;

    const repository = new RecommendationProfileRepository(client);
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 650000;
    profile.activeCycle.cycleId = "integration-current";
    profile.activeCycle.status = "collecting";
    profile.activeCycle.pendingRestartCriteria = {
        sourceMessageId: "integration-reset-message",
        capturedAt: "2026-07-24T00:00:00.000Z",
        legacyCriteria: {
            budgetMin: null,
            budgetMax: 700000,
            preferredBrands: [],
            avoidBrands: [],
            preferredBodyTypes: ["pickup-truck"],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        rankingMode: "comparison_only",
        model: "mock",
        promptVersion: "integration",
    };
    profile.activeCycle.revisions.push({
        operation: "update",
        field: "budgetMax",
        previousValue: 600000,
        value: 650000,
        status: "explicit",
        evidence: {
            messageId: "integration-message",
            text: "งบไม่เกิน 650000",
        },
        reason: "integration round trip",
        model: "mock",
        promptVersion: "integration",
        occurredAt: "2026-07-24T00:00:00.000Z",
    });
    profile.cycleHistory.push({
        cycle: {
            ...createDefaultRecommendationProfile().activeCycle,
            cycleId: "integration-closed",
            status: "closed",
        },
        requirementSnapshot: {
            budgetMin: null,
            budgetMax: 600000,
            preferredBrands: ["honda"],
            avoidBrands: [],
            preferredBodyTypes: ["sedan"],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
        closedAt: "2026-07-24T00:00:00.000Z",
        closeReason: null,
    });

    await repository.save({
        sessionId,
        userId: crypto.randomUUID(),
        currentProfile: profile,
        lastExtractedProfile: createDefaultRecommendationProfile(),
        isValid: true,
        errors: [],
    });

    const roundTrip = await repository.findBySessionId(sessionId);
    assert.equal(roundTrip.currentProfile.budgetMax, 650000);
    assert.equal(
        roundTrip.currentProfile.activeCycle.revisions[0].evidence.messageId,
        "integration-message"
    );
    assert.equal(
        roundTrip.currentProfile.cycleHistory[0].cycle.cycleId,
        "integration-closed"
    );
    assert.equal(
        roundTrip.currentProfile.activeCycle.pendingRestartCriteria
            .legacyCriteria.budgetMax,
        700000
    );

    const invalid = createDefaultRecommendationProfile();
    invalid.budgetMin = 700000;
    invalid.budgetMax = 500000;
    await repository.save({
        sessionId,
        userId: roundTrip.userId,
        currentProfile: invalid,
        lastExtractedProfile: invalid,
        isValid: false,
        errors: ["invalid budget"],
    });
    const afterInvalid = await repository.findBySessionId(sessionId);
    assert.equal(afterInvalid.currentProfile.budgetMax, 650000);
    assert.deepEqual(afterInvalid.errors, ["invalid budget"]);

    const legacyProfile = {
        budgetMax: 500000,
        preferredBrands: ["toyota"],
    };
    await client.query(
        `
        UPDATE chat_recommendation_profiles
        SET current_profile = $1::jsonb
        WHERE session_id = $2
        `,
        [JSON.stringify(legacyProfile), sessionId]
    );
    const legacyRead = await repository.findBySessionId(sessionId);
    assert.equal(legacyRead.currentProfile.budgetMax, 500000);
    assert.deepEqual(legacyRead.currentProfile.preferredBrands, ["toyota"]);
    assert.equal(legacyRead.currentProfile.activeCycle.status, "idle");

    const rawLegacy = await client.query(
        `
        SELECT current_profile
        FROM chat_recommendation_profiles
        WHERE session_id = $1
        `,
        [sessionId]
    );
    assert.equal("activeCycle" in rawLegacy.rows[0].current_profile, false);

    await client.query("ROLLBACK");
    const residue = await client.query(
        "SELECT COUNT(*)::int AS count FROM chat_sessions WHERE id = $1",
        [sessionId]
    );
    assert.equal(residue.rows[0].count, 0);

    console.log(
        JSON.stringify({
            ok: true,
            newProfileRoundTrip: true,
            invalidProfilePreserved: true,
            legacyReadWithoutWrite: true,
            rollbackClean: true,
        })
    );
} catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
} finally {
    client.release();
    await pool.end();
}
