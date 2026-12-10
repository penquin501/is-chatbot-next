import assert from "node:assert/strict";
import test from "node:test";

import {
    PHASE_B_HARD_LIMIT_THB,
    PhaseBBudgetLimitError,
    assertPhaseBBudget,
    buildPhaseBManifest,
    buildPhaseBSchedule,
    executePhaseBScheduledRun,
    phaseBRunnerMode,
} from "./phase-b-runner.ts";

test("builds 24 conversations with call-level execution plans", () => {
    const schedule = buildPhaseBSchedule();
    const manifest = buildPhaseBManifest();
    assert.equal(schedule.length, 24);
    assert.equal(manifest.plannedConversations, 24);
    assert.equal(manifest.initialPlannedCalls, 56);
    assert.equal(manifest.expectedDryRunCalls, 74);
    assert.deepEqual(manifest.callRange, { minimum: 56, maximum: 96 });
    assert.equal(
        new Set(schedule.map((run) => run.checkpointFile)).size,
        24
    );
    assert.equal(
        new Set(schedule.map((run) => run.runId)).size,
        24
    );
});

test("rotates architecture order while preserving shared profile input", () => {
    const schedule = buildPhaseBSchedule();
    assert.deepEqual(
        schedule.slice(0, 6).map((run) => run.conditionId),
        [
            "single",
            "full-multi",
            "conditional-multi",
            "full-multi",
            "conditional-multi",
            "single",
        ]
    );
    for (const profileId of new Set(schedule.map((run) => run.profileId))) {
        const runs = schedule.filter((run) => run.profileId === profileId);
        assert.equal(new Set(runs.map((run) => run.sharedInputKey)).size, 1);
    }
});

test("single and full are fixed while conditional starts with unbiased selection", () => {
    const schedule = buildPhaseBSchedule();
    const single = schedule.find(
        (run) => run.profileId === "SP-C-01" && run.conditionId === "single"
    );
    const full = schedule.find(
        (run) =>
            run.profileId === "SP-C-01" && run.conditionId === "full-multi"
    );
    const conditional = schedule.find(
        (run) =>
            run.profileId === "SP-C-01" &&
            run.conditionId === "conditional-multi"
    );
    const ambiguous = schedule.find(
        (run) =>
            run.profileId === "SP-A-03" &&
            run.conditionId === "conditional-multi"
    );
    assert.deepEqual(single?.calls.map((item) => item.role), ["generalist"]);
    assert.deepEqual(full?.calls.map((item) => item.role), [
        "specialist",
        "specialist",
        "specialist",
        "specialist",
        "synthesis",
    ]);
    assert.deepEqual(conditional?.calls.map((item) => item.role), [
        "advisor_selection",
    ]);
    assert.deepEqual(ambiguous?.calls.map((item) => item.role), [
        "advisor_selection",
    ]);
});

test("conditional appends only model-selected specialists and synthesis", async () => {
    const run = buildPhaseBSchedule().find(
        (item) =>
            item.profileId === "SP-C-01" &&
            item.conditionId === "conditional-multi"
    );
    assert.ok(run);
    const executed = [];
    const result = await executePhaseBScheduledRun({
        run,
        dependencies: {
            beforeCall() {},
            async executeCall({ call }) {
                executed.push(call.specialist ?? call.role);
                return {
                    status: "completed",
                    rawOutput: call.callId,
                    ...(call.role === "advisor_selection"
                        ? { selectedSpecialists: ["mechanic", "usage"] }
                        : {}),
                };
            },
            persistCheckpoint() {},
        },
    });
    assert.equal(result.status, "completed");
    assert.deepEqual(executed, [
        "advisor_selection",
        "usage",
        "mechanic",
        "synthesis",
    ]);
});

test("resumes at call level without executing completed calls again", async () => {
    const run = buildPhaseBSchedule().find(
        (item) => item.conditionId === "full-multi"
    );
    assert.ok(run);
    const executed = [];
    let saved = null;
    const dependencies = {
        beforeCall() {},
        async executeCall({ call }) {
            executed.push(call.callId);
            return { status: "completed", rawOutput: call.callId };
        },
        async persistCheckpoint(checkpoint) {
            saved = structuredClone(checkpoint);
        },
    };
    const first = await executePhaseBScheduledRun({
        run,
        dependencies,
    });
    assert.equal(first.status, "completed");
    assert.equal(executed.length, 5);
    executed.length = 0;
    const resumed = await executePhaseBScheduledRun({
        run,
        checkpoint: saved,
        dependencies,
    });
    assert.equal(resumed.status, "completed");
    assert.deepEqual(executed, []);
});

test("retries a technical failure once but never retries quality failure", async () => {
    const run = buildPhaseBSchedule().find(
        (item) => item.conditionId === "single"
    );
    assert.ok(run);
    let attempts = 0;
    const technical = await executePhaseBScheduledRun({
        run,
        dependencies: {
            beforeCall() {},
            async executeCall() {
                attempts += 1;
                if (attempts === 1) throw new Error("temporary transport");
                return { status: "completed", rawOutput: "ok" };
            },
            persistCheckpoint() {},
        },
    });
    assert.equal(technical.status, "completed");
    assert.equal(attempts, 2);

    attempts = 0;
    const quality = await executePhaseBScheduledRun({
        run,
        dependencies: {
            beforeCall() {},
            async executeCall() {
                attempts += 1;
                return {
                    status: "quality_failure",
                    rawOutput: "invalid structured output",
                };
            },
            persistCheckpoint() {},
        },
    });
    assert.equal(quality.status, "quality_failure");
    assert.equal(attempts, 1);
});

test("timeout is classified as technical and stops after two attempts", async () => {
    const run = buildPhaseBSchedule().find(
        (item) => item.conditionId === "single"
    );
    assert.ok(run);
    let attempts = 0;
    const result = await executePhaseBScheduledRun({
        run,
        dependencies: {
            beforeCall() {},
            async executeCall() {
                attempts += 1;
                return new Promise(() => {});
            },
            persistCheckpoint() {},
            timeoutMs: 2,
        },
    });
    assert.equal(result.status, "technical_failure");
    assert.equal(attempts, 2);
    assert.match(result.calls[0].error, /timed out/);
});

test("budget stop happens before execution and preserves checkpoint", async () => {
    const run = buildPhaseBSchedule()[0];
    let executed = false;
    let saved = null;
    const result = await executePhaseBScheduledRun({
        run,
        dependencies: {
            beforeCall() {
                throw new PhaseBBudgetLimitError();
            },
            async executeCall() {
                executed = true;
                return { status: "completed", rawOutput: null };
            },
            persistCheckpoint(checkpoint) {
                saved = structuredClone(checkpoint);
            },
        },
    });
    assert.equal(result.status, "budget_stopped");
    assert.equal(executed, false);
    assert.equal(saved.status, "budget_stopped");
    assert.equal(result.calls[0].attempts, 0);
});

test("budget guard reserves the next call before the hard limit", () => {
    assert.doesNotThrow(() =>
        assertPhaseBBudget({
            recordedCostThb: 899,
            reservedNextCallThb: 1,
        })
    );
    assert.throws(
        () =>
            assertPhaseBBudget({
                recordedCostThb: PHASE_B_HARD_LIMIT_THB,
                reservedNextCallThb: 0.01,
            }),
        PhaseBBudgetLimitError
    );
    assert.throws(() =>
        assertPhaseBBudget({
            recordedCostThb: -1,
            reservedNextCallThb: 1,
        })
    );
});

test("B2 runner rejects every non-dry mode", () => {
    assert.equal(phaseBRunnerMode(undefined), "dry-run");
    assert.equal(phaseBRunnerMode("dry-run"), "dry-run");
    assert.throws(() => phaseBRunnerMode("live"), /B3 approval/);
});
