import assert from "node:assert/strict";
import test from "node:test";

import {
    buildPilotTokenEstimates,
    buildRoleEvaluationPreflight,
} from "./role-evaluation-preflight.ts";

const options = {
    hardLimitThb: 800,
    usdToThb: 36,
    exchangeRateVersion: "planning-rate-2026-08-08",
};

test("estimates all 15 base calls without provider generation", () => {
    const estimates = buildPilotTokenEstimates();

    assert.equal(Object.keys(estimates).length, 15);
    assert.ok(Object.values(estimates).every((value) => value.inputTokens > 0));
    assert.ok(Object.values(estimates).every((value) => value.outputTokens > 0));
});

test("separates deferred API access from missing local models", () => {
    const report = buildRoleEvaluationPreflight(options);

    assert.equal(report.providerCalls, 0);
    assert.deepEqual(report.statusSummary, {
        ready: 0,
        deferredAccessCheck: 9,
        pricingMissing: 0,
        localModelMissing: 3,
    });
    assert.equal(report.budget.plannedCalls, 180);
    assert.equal(report.budget.unknownCostCalls, 0);
    assert.equal(report.budget.status, "within_budget");
    assert.ok(report.budget.estimatedCostThb > 0);
    assert.ok(report.budget.estimatedCostThb < report.budget.hardLimitThb);
});

test("marks an exact local candidate ready only when installed", () => {
    const report = buildRoleEvaluationPreflight({
        ...options,
        installedLocalModels: ["qwen3.5:4b"],
    });

    assert.equal(report.statusSummary.ready, 1);
    assert.equal(report.statusSummary.localModelMissing, 2);
    assert.equal(
        report.models.find((model) => model.model === "qwen3.5:4b")?.status,
        "ready"
    );
});
