import assert from "node:assert/strict";
import test from "node:test";

import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import { WP5_EXPERIMENT_PLAN } from "./wp5-experiment-plan.ts";

test("locks the approved 72 + 24 + 24 conversation matrix", () => {
    assert.deepEqual(
        WP5_EXPERIMENT_PLAN.phases.map((phase) => phase.plannedConversations),
        [72, 24, 24]
    );
    assert.equal(
        WP5_EXPERIMENT_PLAN.phases.reduce(
            (sum, phase) => sum + phase.plannedConversations,
            0
        ),
        120
    );
});

test("uses all profiles for A and locked complex/personalization subsets", () => {
    assert.equal(WP5_EXPERIMENT_PLAN.phases[0].profileIds.length, 24);
    assert.deepEqual(
        new Set(WP5_EXPERIMENT_PLAN.phases[0].profileIds),
        new Set(SYNTHETIC_PROFILE_DATASET.profiles.map((profile) => profile.id))
    );
    assert.equal(WP5_EXPERIMENT_PLAN.phases[1].profileIds.length, 8);
    assert.equal(WP5_EXPERIMENT_PLAN.phases[2].profileIds.length, 8);
});

test("confirms Phase A and selected Phase B model but keeps Phase C gated", () => {
    const phaseA = WP5_EXPERIMENT_PLAN.phases[0].conditions;
    const phaseB = WP5_EXPERIMENT_PLAN.phases[1].conditions;
    const phaseC = WP5_EXPERIMENT_PLAN.phases[2].conditions;
    assert.equal(
        phaseA.every(
            (condition) =>
                condition.availability === "confirmed" &&
                condition.blocker === null
        ),
        true
    );
    assert.equal(
        phaseB.every(
            (condition) =>
                condition.provider === "openai" &&
                condition.model === "gpt-5.6-luna" &&
                condition.availability === "confirmed" &&
                condition.blocker === null
        ),
        true
    );
    assert.equal(
        phaseC.every(
            (condition) =>
                condition.availability === "preflight_required" &&
                condition.blocker
        ),
        true
    );
});

test("locks fair retry, deterministic parameters and budget allocation", () => {
    assert.equal(WP5_EXPERIMENT_PLAN.protocolVersion, "wp5-protocol-v3");
    assert.equal(
        WP5_EXPERIMENT_PLAN.parameters.samplingMode,
        "provider_default"
    );
    assert.equal(WP5_EXPERIMENT_PLAN.parameters.temperature, null);
    assert.equal(WP5_EXPERIMENT_PLAN.parameters.maxOutputTokens, 4000);
    assert.equal(WP5_EXPERIMENT_PLAN.parameters.technicalRetryLimit, 1);
    assert.equal(WP5_EXPERIMENT_PLAN.parameters.qualityRetryLimit, 0);
    assert.equal(
        WP5_EXPERIMENT_PLAN.phases.reduce(
            (sum, phase) => sum + phase.budgetLimitThb,
            0
        ),
        WP5_EXPERIMENT_PLAN.experimentBudgetLimitThb
    );
    assert.ok(
        WP5_EXPERIMENT_PLAN.experimentBudgetLimitThb <
            WP5_EXPERIMENT_PLAN.apiBudgetLimitThb
    );
});
