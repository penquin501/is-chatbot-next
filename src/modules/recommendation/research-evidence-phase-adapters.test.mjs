import assert from "node:assert/strict";
import test from "node:test";
import { buildPhaseAEvidenceInputs, buildPhaseBEvidenceInputs } from "./research-evidence-phase-adapters.ts";

test("maps Phase A summary into RC-01 and RC-02 evidence inputs", () => {
  const inputs = buildPhaseAEvidenceInputs({
    experimentId: "phase-a-v1",
    protocolVersion: "protocol-v1",
    completedConversations: 72,
    passedConversations: 45,
    limitations: ["synthetic profiles"],
  });
  assert.deepEqual(inputs.map((item) => item.rcId), ["RC-01", "RC-02"]);
  assert.equal(inputs[0].value.rate, 0.625);
  assert.equal(inputs[0].sourceRef, "phase-a-v1");
});

test("maps Phase B summary into RC-05 without inventing a weighted score", () => {
  const [input] = buildPhaseBEvidenceInputs({
    sourceExperimentId: "phase-b-v1",
    rubricVersion: "rubric-v1",
    completedConversations: 24,
    allDimensionsPassed: 20,
    limitations: ["synthetic profiles"],
  });
  assert.equal(input.rcId, "RC-05");
  assert.deepEqual(input.value, { passed: 20, total: 24, rate: 0.8333 });
  assert.equal(input.denominator, "completed_conversations=24");
});
