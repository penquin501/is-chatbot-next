import assert from "node:assert/strict";
import test from "node:test";

import {
    BOOKING_INTENT_PILOT_MATRIX,
    BOOKING_INTENT_PILOT_PROFILES,
    BOOKING_INTENT_PILOT_PROFILE_IDS,
    BOOKING_INTENT_REBOOKING_FIXTURE,
} from "./booking-intent-contract.ts";

test("locks six profiles across three personalization conditions", () => {
    assert.equal(BOOKING_INTENT_PILOT_PROFILES.length, 6);
    assert.deepEqual(
        BOOKING_INTENT_PILOT_PROFILES.map((item) => item.id),
        [...BOOKING_INTENT_PILOT_PROFILE_IDS]
    );
    assert.equal(BOOKING_INTENT_PILOT_MATRIX.length, 18);
    assert.equal(
        new Set(BOOKING_INTENT_PILOT_MATRIX.map((item) => item.runId)).size,
        18
    );
});

test("keeps rebooking outside the locked profile dataset", () => {
    assert.equal(BOOKING_INTENT_REBOOKING_FIXTURE.profileId, "SP-R-03");
    assert.deepEqual(
        BOOKING_INTENT_REBOOKING_FIXTURE.events.map((item) => item.action),
        ["booked", "cancelled", "booked"]
    );
    assert.equal(
        "events" in BOOKING_INTENT_PILOT_PROFILES.find(
            (item) => item.id === "SP-R-03"
        ),
        false
    );
});

