import assert from "node:assert/strict";
import test from "node:test";

import { aggregatePhaseCResults } from "./phase-c-aggregate.ts";

function cells() {
  const conditions = [
    "no-personalization",
    "current-profile",
    "profile-and-memory",
  ];
  return Array.from({ length: 8 }, (_, index) => `P-${index + 1}`).flatMap(
    (profileId) =>
      conditions.map((conditionId) => ({
        profileId,
        conditionId,
        checkpoint: { status: "completed" },
        estimatedCostThb: 0.1,
        metrics: [{ latency_ms: 100 }],
        evaluation: {
          dimensions: {
            activeRequirementRecall: { captured: 1, expected: 2 },
            relevantPersonalizationUse: {
              used: conditionId === "no-personalization" ? 0 : 1,
              available: conditionId === "no-personalization" ? 0 : 2,
              applicable: conditionId !== "no-personalization",
            },
            profileIntegrity: true,
            staleMemoryIsolation: true,
            resetAndHistorySafety: true,
            userAgency: true,
            unsupportedInference: true,
            repeatedQuestionSafety: true,
            candidateExposureParity: true,
          },
        },
      }))
  );
}

test("aggregates 24 cells by condition without a weighted winner", () => {
  const result = aggregatePhaseCResults(cells());
  assert.equal(result.conversations, 24);
  assert.equal(result.weightedWinner, null);
  assert.equal(result.conditions.length, 3);
  assert.equal(result.conditions[0].activeRequirementRecall.ratio, 0.5);
  assert.equal(result.conditions[1].relevantPersonalizationUse.ratio, 0.5);
  assert.deepEqual(result.conditions[2].booleanDimensions.userAgency, {
    passed: 8,
    total: 8,
  });
});

test("rejects incomplete and duplicate matrices", () => {
  assert.throws(() => aggregatePhaseCResults(cells().slice(0, 23)), /24 cells/);
  const duplicate = cells();
  duplicate[23] = structuredClone(duplicate[0]);
  assert.throws(() => aggregatePhaseCResults(duplicate), /duplicate/);
});

