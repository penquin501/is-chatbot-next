import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
    assertBookingIntentFullIsolation,
    buildBookingIntentFullScheduleFromRealInventory,
    executeBookingIntentFullRun,
    rotateBookingIntentFullSchedule,
} from "./booking-intent-full-runner.ts";

const readyDatasetPath =
    "artifacts/experiments/wp5-actual-sale/wp5-real-inventory-2026-07-30T14-29-20-228Z/exposures.json";

async function readyDataset() {
    return JSON.parse(await readFile(readyDatasetPath, "utf8"));
}

test("builds 72 stable calls from a fully-ready real inventory dataset", async () => {
    const schedule = buildBookingIntentFullScheduleFromRealInventory(
        await readyDataset()
    );
    assert.equal(schedule.length, 72);
    assert.equal(new Set(schedule.map((item) => item.runId)).size, 72);
    assert.equal(new Set(schedule.map((item) => item.callId)).size, 72);
});

test("throws instead of fabricating candidates for a not-ready profile", async () => {
    const dataset = await readyDataset();
    dataset.entries[0].status = "insufficient_candidates";
    dataset.entries[0].exposure = null;
    assert.throws(
        () => buildBookingIntentFullScheduleFromRealInventory(dataset),
        /is not ready/
    );
});

test("enforces candidate parity and personalization access after rotation", async () => {
    const schedule = rotateBookingIntentFullSchedule(
        buildBookingIntentFullScheduleFromRealInventory(await readyDataset())
    );
    assert.doesNotThrow(() => assertBookingIntentFullIsolation(schedule));

    const drift = structuredClone(schedule);
    drift[1].exposure.candidates[0].vehicleId = "different";
    assert.throws(
        () => assertBookingIntentFullIsolation(drift),
        /parity violation/
    );

    const leak = structuredClone(schedule);
    leak[0].availableMemorySignals = ["leaked"];
    assert.throws(
        () => assertBookingIntentFullIsolation(leak),
        /access violation/
    );
});

test("resumes terminal checkpoints without executing again", async () => {
    const schedule = buildBookingIntentFullScheduleFromRealInventory(
        await readyDataset()
    );
    const run = schedule[0];
    let executed = 0;
    let saved;
    const first = await executeBookingIntentFullRun({
        run,
        async executeCall() {
            executed += 1;
            return { status: "completed", rawOutput: "ok" };
        },
        persistCheckpoint(value) {
            saved = structuredClone(value);
        },
    });
    const resumed = await executeBookingIntentFullRun({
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
    const schedule = buildBookingIntentFullScheduleFromRealInventory(
        await readyDataset()
    );
    const run = schedule[0];
    let attempts = 0;
    const technical = await executeBookingIntentFullRun({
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
    const quality = await executeBookingIntentFullRun({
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

test("stops before exceeding the approved 12 THB Full-run ceiling", async () => {
    const schedule = buildBookingIntentFullScheduleFromRealInventory(
        await readyDataset()
    );
    const run = schedule[0];
    let executed = false;
    const result = await executeBookingIntentFullRun({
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
