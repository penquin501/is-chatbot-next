import assert from "node:assert/strict";
import test from "node:test";

import {
    ROLE_EVALUATION_PILOT_ITEMS,
    buildRoleEvaluationPilotCallPlan,
    validateRoleEvaluationPilot,
} from "./role-evaluation-pilot.ts";
import {
    ROLE_MODEL_PILOT_VERSION,
    roleEvaluationItemSchema,
    roleEvaluationResultSchema,
} from "./role-evaluation.schema.ts";

test("locks eight valid Items and fifteen primary calls", () => {
    assert.deepEqual(validateRoleEvaluationPilot(), []);
    assert.equal(ROLE_EVALUATION_PILOT_ITEMS.length, 8);
    assert.equal(buildRoleEvaluationPilotCallPlan().length, 15);
    for (const item of ROLE_EVALUATION_PILOT_ITEMS) {
        assert.doesNotThrow(() => roleEvaluationItemSchema.parse(item));
        assert.equal(item.turns.length, item.plannedPrimaryCalls);
    }
});

test("covers all five tasks and maps tasks to the four runtime roles", () => {
    const taskRoles = Object.fromEntries(
        ROLE_EVALUATION_PILOT_ITEMS.map((item) => [item.task, item.runtimeRole])
    );
    assert.deepEqual(taskRoles, {
        intent: "intent",
        requirement: "profile",
        sales_questioning: "sales",
        sales_explanation: "sales",
        advisor: "advisor",
    });
});

test("builds stable unique call IDs without evaluator-only answer leakage", () => {
    const calls = buildRoleEvaluationPilotCallPlan();
    assert.equal(new Set(calls.map((call) => call.callId)).size, calls.length);
    assert.ok(
        calls.every((call) => call.callId.startsWith(`${ROLE_MODEL_PILOT_VERSION}:`))
    );
    const serializedModelInputs = JSON.stringify(calls);
    for (const forbiddenKey of [
        "evaluationSpec",
        "expectedBehavior",
        "prohibitedBehavior",
        "expectedOutput",
        "deterministicChecks",
        "aiJudgeChecks",
        "humanReviewTriggers",
        "rubric",
    ]) {
        assert.equal(serializedModelInputs.includes(forbiddenKey), false);
    }
});

test("locks the corrected 4/3/1/2/5 Pilot call distribution", () => {
    const calls = buildRoleEvaluationPilotCallPlan();
    const counts = calls.reduce((summary, call) => {
        summary[call.task] = (summary[call.task] ?? 0) + 1;
        return summary;
    }, {});
    assert.deepEqual(counts, {
        intent: 4,
        requirement: 3,
        sales_questioning: 1,
        sales_explanation: 2,
        advisor: 5,
    });
});

test("uses five unique ranked candidates for every Advisor call", () => {
    const advisorCalls = buildRoleEvaluationPilotCallPlan().filter(
        (call) => call.task === "advisor"
    );
    assert.equal(advisorCalls.length, 5);
    for (const call of advisorCalls) {
        const candidates = call.modelInput.candidateSnapshot;
        assert.equal(candidates?.length, 5);
        assert.equal(
            new Set(candidates?.map((candidate) => candidate.vehicleId)).size,
            5
        );
        assert.deepEqual(
            candidates?.map((candidate) => candidate.rank),
            [1, 2, 3, 4, 5]
        );
    }
});

test("result schema distinguishes technical, quality and adjudication outcomes", () => {
    const baseResult = {
        runId: "pilot-run-1",
        callId: `${ROLE_MODEL_PILOT_VERSION}:INT-001:turn-1`,
        itemId: "INT-001",
        itemVersion: "v1",
        datasetVersion: "role-evaluation-items-v1",
        protocolVersion: ROLE_MODEL_PILOT_VERSION,
        provider: "fixture",
        model: "fixture-model",
        runtimeRole: "intent",
        repeatIndex: 0,
        turnIndex: 1,
        startedAt: "2026-08-07T00:00:00.000Z",
        completedAt: "2026-08-07T00:00:01.000Z",
        latencyMs: 1000,
        inputTokens: 10,
        outputTokens: 2,
        costThb: 0,
        technicalStatus: "completed",
        rawOutputRef: "artifacts/example.json",
        parsedOutput: { label: "in_scope" },
        deterministicChecks: [
            { check: "exact_label", passed: true, reason: "Matched" },
        ],
        aiJudgeResult: null,
        humanReview: null,
        decisionReasons: ["All deterministic checks passed"],
    };
    for (const finalDecision of [
        "pass",
        "fail",
        "technical_failure",
        "needs_adjudication",
    ]) {
        assert.doesNotThrow(() =>
            roleEvaluationResultSchema.parse({ ...baseResult, finalDecision })
        );
    }
});

