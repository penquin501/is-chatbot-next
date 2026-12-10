import assert from "node:assert/strict";
import test from "node:test";

import {
    BOOKING_INTENT_PILOT_HARD_LIMIT_THB,
    assertBookingIntentIsolation,
    bookingIntentRunnerMode,
    buildBookingIntentManifest,
    buildBookingIntentSchedule,
    executeBookingIntentRun,
} from "./booking-intent-runner.ts";
import {
    buildBookingIntentHumanInput,
} from "./booking-intent-prompts.ts";

test("builds 18 stable calls and a dry-run manifest", () => {
    const schedule = buildBookingIntentSchedule();
    assert.equal(schedule.length, 18);
    assert.equal(new Set(schedule.map((item) => item.runId)).size, 18);
    assert.equal(new Set(schedule.map((item) => item.callId)).size, 18);
    assert.equal(buildBookingIntentManifest().plannedCalls, 18);
});

test("enforces candidate parity and personalization access", () => {
    const schedule = buildBookingIntentSchedule();
    assert.doesNotThrow(() => assertBookingIntentIsolation(schedule));

    const drift = structuredClone(schedule);
    drift[1].exposure.candidates[0].vehicleId = "different";
    assert.throws(
        () => assertBookingIntentIsolation(drift),
        /parity violation/
    );

    const leak = structuredClone(schedule);
    leak[0].availableMemorySignals = ["leaked"];
    assert.throws(
        () => assertBookingIntentIsolation(leak),
        /access violation/
    );
});

test("keeps expected labels and unavailable signals out of model input", () => {
    const run = buildBookingIntentSchedule().find(
        (item) => item.conditionId === "no-personalization"
    );
    assert.ok(run);
    const input = JSON.parse(buildBookingIntentHumanInput(run));
    assert.deepEqual(input.availableProfileSignals, []);
    assert.deepEqual(input.availableMemorySignals, []);
    assert.equal("expectedUnderstanding" in input, false);
    assert.equal("expectedDecision" in input, false);
});

test("resumes terminal checkpoints without executing again", async () => {
    const run = buildBookingIntentSchedule()[0];
    let executed = 0;
    let saved;
    const first = await executeBookingIntentRun({
        run,
        async executeCall() {
            executed += 1;
            return { status: "completed", rawOutput: "ok" };
        },
        persistCheckpoint(value) {
            saved = structuredClone(value);
        },
    });
    const resumed = await executeBookingIntentRun({
        run,
        checkpoint: saved,
        async executeCall() {
            executed += 1;
            return { status: "completed", rawOutput: "unexpected" };
        },
        persistCheckpoint() {},
    });
    assert.equal(first.status, "completed");
    assert.equal(resumed.status, "completed");
    assert.equal(executed, 1);
});

test("retries technical failure once and never retries quality failure", async () => {
    const run = buildBookingIntentSchedule()[0];
    let attempts = 0;
    const technical = await executeBookingIntentRun({
        run,
        async executeCall() {
            attempts += 1;
            if (attempts === 1) throw new Error("temporary");
            return { status: "completed", rawOutput: "ok" };
        },
        persistCheckpoint() {},
    });
    assert.equal(technical.status, "completed");
    assert.equal(attempts, 2);

    attempts = 0;
    const quality = await executeBookingIntentRun({
        run,
        async executeCall() {
            attempts += 1;
            return { status: "quality_failure", rawOutput: "invalid" };
        },
        persistCheckpoint() {},
    });
    assert.equal(quality.status, "quality_failure");
    assert.equal(attempts, 1);
});

test("stops before exceeding the approved 100 THB guard", async () => {
    const run = buildBookingIntentSchedule()[0];
    let executed = false;
    const result = await executeBookingIntentRun({
        run,
        spentThb: BOOKING_INTENT_PILOT_HARD_LIMIT_THB - 1,
        estimatedNextCallThb: 2,
        async executeCall() {
            executed = true;
            return { status: "completed", rawOutput: "unexpected" };
        },
        persistCheckpoint() {},
    });
    assert.equal(result.status, "budget_stopped");
    assert.equal(executed, false);
});

test("supports the separately approved 12 THB Full-run ceiling", async () => {
    const run = buildBookingIntentSchedule()[0];
    let executed = false;
    const result = await executeBookingIntentRun({
        run,
        spentThb: 11.9,
        estimatedNextCallThb: 0.2,
        hardLimitThb: 12,
        async executeCall() {
            executed = true;
            return { status: "completed", rawOutput: "unexpected" };
        },
        persistCheckpoint() {},
    });
    assert.equal(result.status, "budget_stopped");
    assert.equal(executed, false);
});

test("rejects live mode in Step 2", () => {
    assert.equal(bookingIntentRunnerMode("dry-run"), "dry-run");
    assert.throws(
        () => bookingIntentRunnerMode("live"),
        /dry-run only/
    );
});
