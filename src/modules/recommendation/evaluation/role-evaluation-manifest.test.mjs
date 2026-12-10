import assert from "node:assert/strict";
import test from "node:test";

import {
    ROLE_MODEL_CANDIDATES,
    buildRoleEvaluationPilotManifest,
} from "./role-evaluation-manifest.ts";
import { buildRoleEvaluationPilotCallPlan } from "./role-evaluation-pilot.ts";

const options = {
    hardLimitThb: 800,
    usdToThb: 36,
    exchangeRateVersion: "test-rate-2026-08-07",
};

test("builds the locked 12-model, 180-call dry-run without provider calls", () => {
    const manifest = buildRoleEvaluationPilotManifest(options);

    assert.equal(manifest.modelCount, 12);
    assert.equal(manifest.itemCount, 8);
    assert.equal(manifest.callsPerModel, 15);
    assert.equal(manifest.plannedCalls, 180);
    assert.equal(manifest.providerCalls, 0);
    assert.equal(new Set(manifest.calls.map((call) => call.executionCallId)).size, 180);
});

test("blocks the approved registry while token estimates are unavailable", () => {
    const manifest = buildRoleEvaluationPilotManifest(options);

    assert.equal(manifest.budgetStatus, "blocked_unknown_cost");
    assert.equal(manifest.estimatedCostThb, null);
    assert.equal(manifest.unknownCostCalls, 180);
    assert.equal(
        manifest.calls.filter((call) => call.pricingStatus === "pricing_unavailable").length,
        0
    );
    assert.equal(
        manifest.calls.filter(
            (call) => call.pricingStatus === "token_estimate_unavailable"
        ).length,
        180
    );
});

test("calculates an approved complete estimate and permits a run within budget", () => {
    const pricing = {
        inputUsdPerMillionTokens: 1,
        outputUsdPerMillionTokens: 2,
        version: "test-price-v1",
    };
    const candidates = ROLE_MODEL_CANDIDATES.map((candidate) => ({
        ...candidate,
        apiPricing: candidate.provider === "ollama" ? candidate.apiPricing : pricing,
    }));
    const tokenEstimateByBaseCallId = Object.fromEntries(
        buildRoleEvaluationPilotCallPlan().map((call) => [
            call.callId,
            { inputTokens: 1_000, outputTokens: 500 },
        ])
    );
    const manifest = buildRoleEvaluationPilotManifest({
        ...options,
        candidates,
        tokenEstimateByBaseCallId,
    });

    assert.equal(manifest.budgetStatus, "within_budget");
    assert.equal(manifest.unknownCostCalls, 0);
    assert.ok(Math.abs(manifest.estimatedCostThb - 9.72) < 0.000001);
});

test("blocks a complete estimate when it exceeds the hard limit", () => {
    const candidate = {
        candidateId: "paid-test",
        provider: "openai",
        model: "paid-test-model",
        apiPricing: {
            inputUsdPerMillionTokens: 100,
            outputUsdPerMillionTokens: 100,
            version: "test-price-v1",
        },
    };
    const tokenEstimateByBaseCallId = Object.fromEntries(
        buildRoleEvaluationPilotCallPlan().map((call) => [
            call.callId,
            { inputTokens: 100_000, outputTokens: 100_000 },
        ])
    );
    const manifest = buildRoleEvaluationPilotManifest({
        ...options,
        hardLimitThb: 1,
        candidates: [candidate],
        tokenEstimateByBaseCallId,
    });

    assert.equal(manifest.budgetStatus, "blocked_over_budget");
    assert.ok(manifest.estimatedCostThb > manifest.hardLimitThb);
});

test("resumes only pending calls and never repeats terminal checkpoints", () => {
    const first = buildRoleEvaluationPilotManifest(options);
    const checkpoints = [
        { callId: first.calls[0].executionCallId, status: "completed" },
        { callId: first.calls[1].executionCallId, status: "failed" },
        { callId: first.calls[2].executionCallId, status: "skipped" },
    ];
    const resumed = buildRoleEvaluationPilotManifest({ ...options, checkpoints });

    assert.deepEqual(resumed.checkpointSummary, {
        pending: 177,
        completed: 1,
        failed: 1,
        skipped: 1,
    });
    assert.equal(resumed.resumableCallIds.length, 177);
    for (const checkpoint of checkpoints) {
        assert.equal(resumed.resumableCallIds.includes(checkpoint.callId), false);
    }
});

test("rejects duplicate and unknown checkpoint IDs", () => {
    const manifest = buildRoleEvaluationPilotManifest(options);
    const callId = manifest.calls[0].executionCallId;

    assert.throws(() =>
        buildRoleEvaluationPilotManifest({
            ...options,
            checkpoints: [
                { callId, status: "completed" },
                { callId, status: "completed" },
            ],
        })
    );
    assert.throws(() =>
        buildRoleEvaluationPilotManifest({
            ...options,
            checkpoints: [{ callId: "unknown", status: "completed" }],
        })
    );
});
