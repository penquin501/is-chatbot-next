import type { ResearchAdapterInput } from "./research-evidence-adapters.ts";

export type PhaseAResult = {
  experimentId: string;
  protocolVersion: string;
  completedConversations: number;
  passedConversations: number;
  limitations: readonly string[];
};

export type PhaseBResult = {
  sourceExperimentId: string;
  rubricVersion: string;
  completedConversations: number;
  allDimensionsPassed: number;
  limitations: readonly string[];
};

function passRate(passed: number, total: number) {
  return total ? Math.round((passed / total) * 10_000) / 10_000 : null;
}

export function buildPhaseAEvidenceInputs(result: PhaseAResult): ResearchAdapterInput[] {
  const limitation = result.limitations.join("; ");
  const common = {
    sourceTable: "evaluation_artifacts",
    sourceRef: result.experimentId,
    recordCount: result.completedConversations,
    denominator: `completed_conversations=${result.completedConversations}`,
    evidenceType: "historical_evaluation",
    protocolVersion: result.protocolVersion,
    limitation,
  } as const;

  return [
    {
      ...common,
      rcId: "RC-01",
      metricName: "intent_understanding_pass_rate",
      value: {
        passed: result.passedConversations,
        total: result.completedConversations,
        rate: passRate(result.passedConversations, result.completedConversations),
      },
    },
    {
      ...common,
      rcId: "RC-02",
      metricName: "requirement_understanding_pass_rate",
      value: {
        passed: result.passedConversations,
        total: result.completedConversations,
        rate: passRate(result.passedConversations, result.completedConversations),
      },
    },
  ];
}

export function buildPhaseBEvidenceInputs(result: PhaseBResult): ResearchAdapterInput[] {
  return [
    {
      rcId: "RC-05",
      metricName: "advisor_grounding_all_dimensions_pass_rate",
      evidenceType: "historical_evaluation",
      sourceTable: "evaluation_artifacts",
      sourceRef: result.sourceExperimentId,
      value: {
        passed: result.allDimensionsPassed,
        total: result.completedConversations,
        rate: passRate(result.allDimensionsPassed, result.completedConversations),
      },
      recordCount: result.completedConversations,
      denominator: `completed_conversations=${result.completedConversations}`,
      limitation: result.limitations.join("; "),
      protocolVersion: result.rubricVersion,
    },
  ];
}
