import test from "node:test";
import assert from "node:assert/strict";
import { buildEvaluationAdapterInput, validateResearchAdapterInput } from "./research-evidence-adapters.ts";

test("adapter supports a complete RC-02 evaluation input", () => {
    const input = buildEvaluationAdapterInput({
        rcId: "RC-02",
        metricName: "profile_field_f1",
        sourceTable: "evaluation_artifacts",
        sourceRef: "phase-a-v1",
        value: { f1: 0.8 },
        recordCount: 24,
        denominator: "24 labeled profiles",
    });
    assert.equal(validateResearchAdapterInput(input).status, "supported");
});

test("adapter blocks RC-07 without adjudication source", () => {
    const input = buildEvaluationAdapterInput({
        rcId: "RC-07",
        metricName: "agreement",
        sourceTable: "",
        sourceRef: "",
        value: { agreement: 0.9 },
        recordCount: 10,
        denominator: "10 cases",
    });
    const gate = validateResearchAdapterInput(input);
    assert.equal(gate.status, "insufficient");
    assert.ok(gate.missingEvidence.includes("source reference"));
});
