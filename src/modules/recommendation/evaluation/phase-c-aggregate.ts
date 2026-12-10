import type { PhaseCConditionId } from "./phase-c-personalization-contract.ts";

export const PHASE_C_AGGREGATE_VERSION = "wp5-phase-c-aggregate-v1";

export type PhaseCAggregateInput = {
  profileId: string;
  conditionId: PhaseCConditionId;
  checkpoint: { status: string };
  estimatedCostThb: number;
  metrics: Array<{ latency_ms: number }>;
  evaluation: {
    dimensions: {
      activeRequirementRecall: { captured: number; expected: number };
      relevantPersonalizationUse: {
        used: number;
        available: number;
        applicable: boolean;
      };
      profileIntegrity: boolean;
      staleMemoryIsolation: boolean;
      resetAndHistorySafety: boolean;
      userAgency: boolean;
      unsupportedInference: boolean;
      repeatedQuestionSafety: boolean;
      candidateExposureParity: boolean;
    };
  };
};

const booleanDimensions = [
  "profileIntegrity",
  "staleMemoryIsolation",
  "resetAndHistorySafety",
  "userAgency",
  "unsupportedInference",
  "repeatedQuestionSafety",
  "candidateExposureParity",
] as const;

function ratio(numerator: number, denominator: number): number | null {
  if (!denominator) return null;
  return Math.round((numerator / denominator) * 10_000) / 10_000;
}

export function aggregatePhaseCResults(results: PhaseCAggregateInput[]) {
  if (results.length !== 24) {
    throw new Error("Phase C aggregate requires exactly 24 cells");
  }
  const keys = results.map((item) => `${item.profileId}:${item.conditionId}`);
  if (new Set(keys).size !== 24) {
    throw new Error("Phase C aggregate contains duplicate cells");
  }
  const profileIds = [...new Set(results.map((item) => item.profileId))];
  if (profileIds.length !== 8) {
    throw new Error("Phase C aggregate requires exactly 8 profiles");
  }

  const conditions: PhaseCConditionId[] = [
    "no-personalization",
    "current-profile",
    "profile-and-memory",
  ];
  return {
    schemaVersion: PHASE_C_AGGREGATE_VERSION,
    conversations: results.length,
    profiles: profileIds.length,
    weightedWinner: null,
    conditions: conditions.map((conditionId) => {
      const cells = results.filter((item) => item.conditionId === conditionId);
      const captured = cells.reduce(
        (sum, item) =>
          sum + item.evaluation.dimensions.activeRequirementRecall.captured,
        0
      );
      const expected = cells.reduce(
        (sum, item) =>
          sum + item.evaluation.dimensions.activeRequirementRecall.expected,
        0
      );
      const used = cells.reduce(
        (sum, item) =>
          sum + item.evaluation.dimensions.relevantPersonalizationUse.used,
        0
      );
      const available = cells.reduce(
        (sum, item) =>
          sum + item.evaluation.dimensions.relevantPersonalizationUse.available,
        0
      );
      return {
        conditionId,
        conversations: cells.length,
        completed: cells.filter((item) => item.checkpoint.status === "completed").length,
        activeRequirementRecall: {
          captured,
          expected,
          ratio: ratio(captured, expected),
        },
        relevantPersonalizationUse: {
          used,
          available,
          ratio: ratio(used, available),
          applicableCells: cells.filter(
            (item) =>
              item.evaluation.dimensions.relevantPersonalizationUse.applicable
          ).length,
        },
        booleanDimensions: Object.fromEntries(
          booleanDimensions.map((dimension) => [
            dimension,
            {
              passed: cells.filter(
                (item) => item.evaluation.dimensions[dimension]
              ).length,
              total: cells.length,
            },
          ])
        ),
        modelCalls: cells.reduce((sum, item) => sum + item.metrics.length, 0),
        summedLatencyMs: cells.reduce(
          (sum, item) =>
            sum +
            item.metrics.reduce(
              (metricSum, metric) => metricSum + metric.latency_ms,
              0
            ),
          0
        ),
        estimatedCostThb:
          Math.round(
            cells.reduce((sum, item) => sum + item.estimatedCostThb, 0) *
              1_000_000
          ) / 1_000_000,
      };
    }),
  };
}

