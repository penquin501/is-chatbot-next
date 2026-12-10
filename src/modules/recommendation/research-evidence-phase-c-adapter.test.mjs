import assert from "node:assert/strict";
import test from "node:test";
import { buildPhaseCEvidenceInputs } from "./research-evidence-phase-c-adapter.ts";

test("maps each Phase C condition to traceable RC-03 and RC-04 records", () => {
  const inputs = buildPhaseCEvidenceInputs({
    schemaVersion: "phase-c-v1",
    conversations: 24,
    profiles: 8,
    conditions: [{
      conditionId: "current-profile",
      conversations: 8,
      completed: 8,
      activeRequirementRecall: { captured: 18, expected: 20, ratio: 0.9 },
      booleanDimensions: {
        profileIntegrity: { passed: 8, total: 8 },
        userAgency: { passed: 7, total: 8 },
      },
    }],
  });
  assert.deepEqual(inputs.map((item) => item.rcId), ["RC-03", "RC-04"]);
  assert.equal(inputs[0].sourceRef, "phase-c-v1:current-profile");
  assert.equal(inputs[1].value.passed, 7);
  assert.equal(inputs[1].denominator, "completed_cells=8");
});
