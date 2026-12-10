import assert from "node:assert/strict";
import test from "node:test";

import {
    BOOKING_INTENT_RESULT,
} from "./booking-intent-result.ts";

const allDecisions = BOOKING_INTENT_RESULT.profiles.flatMap((profile) =>
    Object.values(profile.decisions).flat()
);

test("publishes all 18 profile-condition cells and 54 decisions", () => {
    assert.equal(BOOKING_INTENT_RESULT.profiles.length, 6);
    assert.equal(
        BOOKING_INTENT_RESULT.profiles.reduce(
            (sum, profile) => sum + Object.keys(profile.decisions).length,
            0
        ),
        18
    );
    assert.equal(allDecisions.length, 54);
});

test("condition aggregates match the versioned profile matrix", () => {
    for (const condition of BOOKING_INTENT_RESULT.conditions) {
        const decisions = BOOKING_INTENT_RESULT.profiles.flatMap(
            (profile) => profile.decisions[condition.id]
        );
        assert.equal(
            decisions.filter((item) => item === "not_interested").length,
            condition.notInterested
        );
        assert.equal(
            decisions.filter((item) => item === "interested").length,
            condition.interested
        );
        assert.equal(
            decisions.filter((item) => item === "booked").length,
            condition.booked
        );
    }
});

test("exposes only client-safe aggregate fields", () => {
    const serialized = JSON.stringify(BOOKING_INTENT_RESULT);
    for (const forbidden of [
        "rawOutput",
        "rationale",
        "evidenceKeys",
        "prompt",
        "response",
        "apiKey",
        "sessionId",
    ]) {
        assert.doesNotMatch(serialized, new RegExp(forbidden, "i"));
    }
    assert.equal(BOOKING_INTENT_RESULT.storesContentInSupabase, false);
});

test("marks the only observed personalization change", () => {
    assert.deepEqual(
        BOOKING_INTENT_RESULT.profiles
            .filter((profile) => profile.changedByPersonalization)
            .map((profile) => profile.id),
        ["SP-R-03"]
    );
});

