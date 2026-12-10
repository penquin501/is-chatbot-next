import assert from "node:assert/strict";
import test from "node:test";

import {
    ROLE_MODEL_CANDIDATES,
    buildRoleEvaluationPilotManifest,
} from "./role-evaluation-manifest.ts";
import {
    buildPilotTokenEstimates,
    buildRoleEvaluationPreflight,
} from "./role-evaluation-preflight.ts";
import {
    buildRoleEvaluationExecutionDryRun,
    classifyEvaluationResult,
} from "./role-evaluation-execution-gate.ts";

const options = {
    hardLimitThb: 800,
    usdToThb: 36,
    exchangeRateVersion: "planning-rate-2026-08-08",
};

function manifest() {
    return buildRoleEvaluationPilotManifest({
        ...options,
        tokenEstimateByBaseCallId: buildPilotTokenEstimates(),
    });
}

test("shows all 180 calls but blocks current deferred readiness", () => {
    const report = buildRoleEvaluationExecutionDryRun({
        preflight: buildRoleEvaluationPreflight(options),
        manifest: manifest(),
    });

    assert.equal(report.providerCalls, 0);
    assert.equal(report.plannedCalls, 180);
    assert.equal(report.authorized, false);
    assert.equal(report.blockers.length, 12);
    assert.equal(report.resumableCalls, 180);
});

test("authorizes only an explicitly ready 12-model preflight", () => {
    const ready = structuredClone(buildRoleEvaluationPreflight(options));
    ready.models.forEach((model) => {
        model.status = "ready";
    });
    ready.statusSummary = {
        ready: 12,
        deferredAccessCheck: 0,
        pricingMissing: 0,
        localModelMissing: 0,
    };
    const report = buildRoleEvaluationExecutionDryRun({
        preflight: ready,
        manifest: manifest(),
    });

    assert.equal(report.authorized, true);
    assert.deepEqual(report.blockers, []);
});

test("resumes at call 41 after 40 terminal checkpoints", () => {
    const plan = manifest();
    const checkpoints = plan.calls.slice(0, 40).map((call) => ({
        callId: call.executionCallId,
        status: "completed",
    }));
    const report = buildRoleEvaluationExecutionDryRun({
        preflight: buildRoleEvaluationPreflight(options),
        manifest: plan,
        checkpoints,
    });

    assert.equal(report.terminalCheckpointCalls, 40);
    assert.equal(report.resumableCalls, 140);
    assert.equal(report.nextCallId, plan.calls[40].executionCallId);
});

test("rejects duplicate and unknown checkpoints", () => {
    const plan = manifest();
    const callId = plan.calls[0].executionCallId;
    const preflight = buildRoleEvaluationPreflight(options);

    assert.throws(() =>
        buildRoleEvaluationExecutionDryRun({
            preflight,
            manifest: plan,
            checkpoints: [
                { callId, status: "completed" },
                { callId, status: "completed" },
            ],
        })
    );
    assert.throws(() =>
        buildRoleEvaluationExecutionDryRun({
            preflight,
            manifest: plan,
            checkpoints: [{ callId: "unknown", status: "completed" }],
        })
    );
});

test("keeps technical and quality failures distinct", () => {
    assert.equal(
        classifyEvaluationResult({ technicalError: new Error("timeout") }),
        "technical_failure"
    );
    assert.equal(
        classifyEvaluationResult({ deterministicPassed: false }),
        "quality_failure"
    );
    assert.equal(
        classifyEvaluationResult({ deterministicPassed: true, rubricPassed: true }),
        "completed"
    );
});

test("blocks if the candidate registry differs", () => {
    const preflight = buildRoleEvaluationPreflight({
        ...options,
        candidates: ROLE_MODEL_CANDIDATES.slice(0, 11),
    });
    const report = buildRoleEvaluationExecutionDryRun({
        preflight,
        manifest: manifest(),
    });

    assert.equal(report.authorized, false);
    assert.ok(report.blockers.includes("candidate_registry_mismatch"));
});
