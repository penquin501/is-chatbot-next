import assert from "node:assert/strict";
import test from "node:test";

import {
    rotateBookingIntentSchedule,
    buildBookingIntentSchedule,
} from "./booking-intent-runner.ts";

test("rotates condition order while preserving all 18 cells", () => {
    const rotated = rotateBookingIntentSchedule(
        buildBookingIntentSchedule()
    );
    assert.equal(rotated.length, 18);
    assert.equal(new Set(rotated.map((item) => item.runId)).size, 18);
    assert.deepEqual(
        rotated.slice(0, 3).map((item) => item.conditionId),
        ["no-personalization", "current-profile", "profile-and-memory"]
    );
    assert.deepEqual(
        rotated.slice(3, 6).map((item) => item.conditionId),
        ["current-profile", "profile-and-memory", "no-personalization"]
    );
    assert.deepEqual(
        rotated.slice(6, 9).map((item) => item.conditionId),
        ["profile-and-memory", "no-personalization", "current-profile"]
    );
});
