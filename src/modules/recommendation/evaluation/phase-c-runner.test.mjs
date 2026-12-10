import assert from "node:assert/strict";
import test from "node:test";

import {
  PHASE_C_HARD_LIMIT_THB,
  assertPhaseCExperimentIsolation,
  buildPhaseCManifest,
  buildPhaseCSchedule,
  executePhaseCScheduledRun,
  phaseCRunnerMode,
} from "./phase-c-runner.ts";

test("builds 24 stable one-call conversations", () => {
  const schedule = buildPhaseCSchedule();
  assert.equal(schedule.length, 24);
  assert.equal(new Set(schedule.map((run) => run.runId)).size, 24);
  assert.equal(new Set(schedule.map((run) => run.callId)).size, 24);
  assert.equal(buildPhaseCManifest().plannedCalls, 24);
});

test("validates condition access and candidate exposure parity", () => {
  const schedule = buildPhaseCSchedule();
  assert.doesNotThrow(() => assertPhaseCExperimentIsolation(schedule));
  const invalid = structuredClone(schedule);
  invalid[1].candidateIds = ["drift"];
  assert.throws(() => assertPhaseCExperimentIsolation(invalid), /parity violation/);
  const leaked = structuredClone(schedule);
  leaked[0].availableMemorySignals = ["leak"];
  assert.throws(() => assertPhaseCExperimentIsolation(leaked), /access violation/);
});

test("resumes terminal checkpoint without another execution", async () => {
  const run = buildPhaseCSchedule()[0];
  let executed = 0;
  let saved;
  const execute = () => {
    executed += 1;
    return Promise.resolve({ status: "completed", rawOutput: "ok", costThb: 0 });
  };
  const first = await executePhaseCScheduledRun({
    run,
    executeCall: execute,
    persistCheckpoint(value) { saved = structuredClone(value); },
  });
  assert.equal(first.status, "completed");
  const resumed = await executePhaseCScheduledRun({
    run,
    checkpoint: saved,
    executeCall: execute,
    persistCheckpoint() {},
  });
  assert.equal(resumed.status, "completed");
  assert.equal(executed, 1);
});

test("retries technical failure once and never retries quality failure", async () => {
  const run = buildPhaseCSchedule()[0];
  let attempts = 0;
  const technical = await executePhaseCScheduledRun({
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
  const quality = await executePhaseCScheduledRun({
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

test("stops before a call that would exceed the 600 THB guard", async () => {
  const run = buildPhaseCSchedule()[0];
  let executed = false;
  const checkpoint = await executePhaseCScheduledRun({
    run,
    spentThb: PHASE_C_HARD_LIMIT_THB - 1,
    estimatedNextCallThb: 2,
    async executeCall() {
      executed = true;
      return { status: "completed", rawOutput: "unexpected" };
    },
    persistCheckpoint() {},
  });
  assert.equal(checkpoint.status, "budget_stopped");
  assert.equal(executed, false);
});

test("allows a pilot to enforce its smaller approved budget", async () => {
  const run = buildPhaseCSchedule()[0];
  let executed = false;
  const checkpoint = await executePhaseCScheduledRun({
    run,
    spentThb: 49,
    estimatedNextCallThb: 2,
    hardLimitThb: 50,
    async executeCall() {
      executed = true;
      return { status: "completed", rawOutput: "unexpected" };
    },
    persistCheckpoint() {},
  });
  assert.equal(checkpoint.status, "budget_stopped");
  assert.equal(executed, false);
});

test("rejects every mode except dry-run", () => {
  assert.equal(phaseCRunnerMode("dry-run"), "dry-run");
  assert.throws(() => phaseCRunnerMode("live"), /dry-run only/);
});
