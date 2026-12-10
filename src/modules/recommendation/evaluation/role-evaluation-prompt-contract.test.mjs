import assert from "node:assert/strict";
import test from "node:test";

import {
    buildRoleEvaluationPilotCallPlan,
} from "./role-evaluation-pilot.ts";
import {
    ROLE_EVALUATION_PROMPT_CONTRACT_VERSION,
    buildRoleEvaluationPilotPrompts,
    buildRoleEvaluationPrompt,
} from "./role-evaluation-prompt-contract.ts";

const forbiddenKeys = [
    "evaluationSpec",
    "expectedBehavior",
    "prohibitedBehavior",
    "expectedOutput",
    "deterministicChecks",
    "aiJudgeChecks",
    "humanReviewTriggers",
    "rubric",
];

test("builds one versioned prompt envelope for all 15 Pilot calls", () => {
    const calls = buildRoleEvaluationPilotCallPlan();
    const prompts = buildRoleEvaluationPilotPrompts(calls);

    assert.equal(prompts.length, 15);
    assert.ok(
        prompts.every(
            (prompt) =>
                prompt.contractVersion ===
                ROLE_EVALUATION_PROMPT_CONTRACT_VERSION
        )
    );
    assert.deepEqual(
        prompts.reduce((summary, prompt) => {
            summary[prompt.task] = (summary[prompt.task] ?? 0) + 1;
            return summary;
        }, {}),
        {
            intent: 4,
            requirement: 3,
            sales_questioning: 1,
            sales_explanation: 2,
            advisor: 5,
        }
    );
});

test("never serializes evaluator-only keys into a final prompt", () => {
    const prompts = buildRoleEvaluationPilotPrompts(
        buildRoleEvaluationPilotCallPlan()
    );
    const serialized = JSON.stringify(prompts);

    for (const key of forbiddenKeys) {
        assert.equal(serialized.includes(key), false, key);
    }
});

test("is deterministic and independent of provider identity", () => {
    const call = buildRoleEvaluationPilotCallPlan()[0];

    assert.deepEqual(
        buildRoleEvaluationPrompt(structuredClone(call)),
        buildRoleEvaluationPrompt(structuredClone(call))
    );
    assert.equal("provider" in buildRoleEvaluationPrompt(call), false);
    assert.equal("model" in buildRoleEvaluationPrompt(call), false);
});

test("locks task output modes and runtime output ceilings", () => {
    const prompts = buildRoleEvaluationPilotPrompts(
        buildRoleEvaluationPilotCallPlan()
    );
    const byTask = Object.fromEntries(
        prompts.map((prompt) => [prompt.task, prompt])
    );

    assert.equal(byTask.intent.outputMode, "exact_label");
    assert.equal(byTask.intent.maxOutputTokens, 8);
    assert.equal(byTask.requirement.outputMode, "strict_json");
    assert.equal(byTask.requirement.maxOutputTokens, 1_200);
    assert.equal(byTask.sales_questioning.outputMode, "thai_text");
    assert.equal(byTask.sales_explanation.outputMode, "thai_text");
    assert.equal(byTask.advisor.maxOutputTokens, 2_800);
});

test("preserves exact user and candidate inputs without expected answers", () => {
    const calls = buildRoleEvaluationPilotCallPlan();
    const prompts = calls.map(buildRoleEvaluationPrompt);

    calls.forEach((call, index) => {
        assert.ok(prompts[index].userPrompt.includes(call.modelInput.userMessage));
        for (const candidate of call.modelInput.candidateSnapshot ?? []) {
            assert.ok(prompts[index].userPrompt.includes(candidate.vehicleId));
            assert.ok(prompts[index].userPrompt.includes(candidate.title));
        }
    });
});
