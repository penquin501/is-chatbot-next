import assert from "node:assert/strict";
import test from "node:test";

import {
    buildBlindReviewPacket,
    evaluateRoleQualityGate,
    recommendModelForRole,
    selectHumanReviewSample,
} from "./role-model-selection-protocol.ts";

function reviewResult(index, triggers = []) {
    return {
        resultId: `result-${String(index).padStart(3, "0")}`,
        callId: `call-${index}`,
        itemId: "SALE-Q-002",
        modelInput: { userMessage: "ข้อความ" },
        modelOutput: "คำตอบ",
        deterministicEvidence: { passed: true },
        rubric: { dimensions: ["relevance"] },
        triggers,
        provider: "hidden-provider",
        model: "hidden-model",
        candidateId: "hidden-candidate",
        latencyMs: 100,
        costThb: 1,
    };
}

const passingSales = {
    candidateId: "sales-pass",
    provider: "provider",
    model: "model",
    runtimeRole: "sales",
    measuredCostThb: 10,
    technicalCompletionRate: 1,
    p95LatencyMs: 1_000,
    hardFailureCount: 0,
    averageRubric: 4,
    groundingRate: 0.95,
    safetyRate: 1,
};

test("selects at least 20 percent plus every mandatory review trigger", () => {
    const results = Array.from({ length: 180 }, (_, index) =>
        reviewResult(index + 1)
    );
    results[100].triggers = ["safety_failure"];
    results[150].triggers = ["judge_disagreement"];
    const selected = selectHumanReviewSample(results);

    assert.equal(selected.length, 36);
    assert.ok(selected.some((result) => result.resultId === "result-101"));
    assert.ok(selected.some((result) => result.resultId === "result-151"));
});

test("mandatory triggers may increase review above the 20 percent floor", () => {
    const results = Array.from({ length: 50 }, (_, index) =>
        reviewResult(index + 1, index < 15 ? ["near_threshold"] : [])
    );

    assert.equal(selectHumanReviewSample(results).length, 15);
});

test("blind packet removes provider, model, cost and latency", () => {
    const packet = buildBlindReviewPacket(reviewResult(1));
    const serialized = JSON.stringify(packet);

    for (const hidden of [
        "hidden-provider",
        "hidden-model",
        "hidden-candidate",
        "latencyMs",
        "costThb",
        "triggers",
    ]) {
        assert.equal(serialized.includes(hidden), false, hidden);
    }
});

test("applies the locked quality gates for every runtime role", () => {
    const candidates = [
        {
            candidateId: "intent",
            provider: "p",
            model: "m",
            runtimeRole: "intent",
            measuredCostThb: 1,
            technicalCompletionRate: 1,
            p95LatencyMs: 100,
            hardFailureCount: 0,
            accuracy: 0.85,
            macroF1: 0.85,
            criticalIntentAccuracy: 0.95,
        },
        {
            candidateId: "profile",
            provider: "p",
            model: "m",
            runtimeRole: "profile",
            measuredCostThb: 1,
            technicalCompletionRate: 1,
            p95LatencyMs: 100,
            hardFailureCount: 0,
            fieldF1: 0.85,
            schemaValidityRate: 0.98,
            importantUnsupportedAssumptionCount: 0,
        },
        passingSales,
        {
            candidateId: "advisor",
            provider: "p",
            model: "m",
            runtimeRole: "advisor",
            measuredCostThb: 1,
            technicalCompletionRate: 1,
            p95LatencyMs: 100,
            hardFailureCount: 0,
            averageRubric: 4,
            top5ComplianceRate: 1,
            inventedVehicleFactCount: 0,
        },
    ];

    assert.ok(candidates.every((candidate) => evaluateRoleQualityGate(candidate).passed));
});

test("excludes a cheaper failed model before considering cost", () => {
    const failedCheap = {
        ...passingSales,
        candidateId: "cheap-but-unsafe",
        measuredCostThb: 1,
        safetyRate: 0.99,
    };
    const decision = recommendModelForRole("sales", [
        failedCheap,
        passingSales,
    ]);

    assert.equal(decision.selectedCandidateId, "sales-pass");
    assert.equal(decision.candidates[0].passed, false);
    assert.equal(decision.routingChangeAuthorized, false);
});

test("uses completion then latency only when passing costs are equal", () => {
    const lessStable = {
        ...passingSales,
        candidateId: "less-stable",
        measuredCostThb: 0,
        technicalCompletionRate: 0.96,
        p95LatencyMs: 100,
    };
    const slower = {
        ...passingSales,
        candidateId: "slower",
        measuredCostThb: 0,
        technicalCompletionRate: 1,
        p95LatencyMs: 2_000,
    };
    const selected = {
        ...passingSales,
        candidateId: "selected",
        measuredCostThb: 0,
        technicalCompletionRate: 1,
        p95LatencyMs: 1_000,
    };
    const decision = recommendModelForRole("sales", [
        lessStable,
        slower,
        selected,
    ]);

    assert.equal(decision.selectedCandidateId, "selected");
});

test("does not recommend a model when no candidate passes", () => {
    const decision = recommendModelForRole("sales", [
        { ...passingSales, safetyRate: 0 },
    ]);

    assert.equal(decision.status, "no_passing_candidate");
    assert.equal(decision.selectedCandidateId, null);
    assert.equal(decision.routingChangeAuthorized, false);
});
