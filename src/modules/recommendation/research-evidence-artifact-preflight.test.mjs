import assert from "node:assert/strict";
import test from "node:test";
import { buildPhaseBArtifactInputs, buildPhaseCArtifactInputs, preflightArtifactInputs, preflightLocalEvidence } from "./research-evidence-artifact-preflight.ts";

test("normalizes the checked-in Phase B aggregate into RC-05 evidence", () => {
  const [input] = buildPhaseBArtifactInputs({
    schemaVersion: "wp5-phase-b-aggregate-v1",
    sourceExperimentId: "phase-b-v1",
    rubricVersion: "rubric-v1",
    completedConversations: 24,
    allDimensionsPassed: 20,
    interpretationBoundary: "ห้ามรวมผลเป็น weighted winner",
  });
  assert.equal(input.rcId, "RC-05");
  assert.equal(input.recordCount, 24);
  assert.equal(input.denominator, "completed_conversations=24");
  assert.equal(preflightArtifactInputs([input]).supportedByGenericGate.length, 1);
});

test("maps the checked-in Phase C aggregate into traceable RC-03 and RC-04 inputs", () => {
  const inputs = buildPhaseCArtifactInputs({
    schemaVersion: "wp5-phase-c-aggregate-v1",
    conversations: 8,
    profiles: 2,
    conditions: [{
      conditionId: "current-profile",
      completed: 8,
      activeRequirementRecall: { captured: 8, expected: 8, ratio: 1 },
      booleanDimensions: {
        profileIntegrity: { passed: 8, total: 8 },
        userAgency: { passed: 8, total: 8 },
      },
    }],
  });
  assert.deepEqual(inputs.map((input) => input.rcId), ["RC-03", "RC-04"]);
  assert.deepEqual(preflightArtifactInputs(inputs).insufficientByGenericGate, []);
});

test("keeps local data with missing research prerequisites as insufficient", () => {
  const result = preflightLocalEvidence({
    inventorySnapshots: 450,
    dashboardEvents: 287,
    modelRuns: 959,
    hasInventoryCohort: false,
    hasEligibleCycleDenominator: false,
    hasEventTaxonomy: false,
    hasModelBaseline: false,
    hasModelCostMetrics: false,
    hasModelQualityScores: false,
  });
  assert.deepEqual(result.map((item) => item.canRunAuto), [true, true, true]);
  assert.deepEqual(result.map((item) => item.evidenceStatus), ["insufficient", "insufficient", "insufficient"]);
  assert.ok(result[0].missingEvidence.includes("locked inventory cohort and source linkage"));
  assert.ok(result[1].missingEvidence.includes("eligible-cycle denominator"));
  assert.ok(result[1].missingEvidence.includes("interested/attempted event taxonomy coverage"));
  assert.ok(result[2].missingEvidence.includes("production baseline/comparison run"));
  assert.ok(result[2].missingEvidence.includes("complete cost metrics"));
});

test("rejects an unsupported Phase B artifact schema instead of guessing fields", () => {
  assert.throws(
    () => buildPhaseBArtifactInputs({ schemaVersion: "unknown" }),
    /schemaVersion is unsupported/,
  );
});
