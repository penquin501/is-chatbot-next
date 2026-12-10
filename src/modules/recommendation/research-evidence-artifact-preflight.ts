import { buildPhaseBEvidenceInputs, type PhaseBResult } from "./research-evidence-phase-adapters.ts";
import { buildPhaseCEvidenceInputs, type PhaseCAggregate } from "./research-evidence-phase-c-adapter.ts";
import { validateResearchAdapterInput, type ResearchAdapterInput } from "./research-evidence-adapters.ts";

type JsonRecord = Record<string, unknown>;

export type ArtifactPreflightResult = {
  rcIds: string[];
  inputs: ResearchAdapterInput[];
  supportedByGenericGate: string[];
  insufficientByGenericGate: Array<{ rcId: string; missingEvidence: string[] }>;
};

export type LocalEvidenceCounts = {
  inventorySnapshots: number;
  dashboardEvents: number;
  modelRuns: number;
  hasInventoryCohort: boolean;
  hasEligibleCycleDenominator: boolean;
  hasEventTaxonomy: boolean;
  hasModelBaseline: boolean;
  hasModelCostMetrics: boolean;
  hasModelQualityScores: boolean;
};

export type LocalEvidencePreflightItem = {
  rcId: "RC-09" | "RC-10" | "RC-11";
  canRunAuto: boolean;
  evidenceStatus: "supported" | "insufficient";
  missingEvidence: string[];
};

function record(value: unknown, label: string): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as JsonRecord;
}

function stringField(value: JsonRecord, key: string, label: string): string {
  const result = value[key];
  if (typeof result !== "string" || result.trim() === "") {
    throw new Error(`${label}.${key} is required`);
  }
  return result;
}

function nonNegativeNumber(value: JsonRecord, key: string, label: string): number {
  const result = value[key];
  if (typeof result !== "number" || !Number.isFinite(result) || result < 0) {
    throw new Error(`${label}.${key} must be a non-negative number`);
  }
  return result;
}

export function buildPhaseBArtifactInputs(artifact: unknown): ResearchAdapterInput[] {
  const value = record(artifact, "phase B artifact");
  const label = "phase B artifact";
  const schemaVersion = stringField(value, "schemaVersion", label);
  if (schemaVersion !== "wp5-phase-b-aggregate-v1") {
    throw new Error(`${label}.schemaVersion is unsupported: ${schemaVersion}`);
  }

  const input: PhaseBResult = {
    sourceExperimentId: stringField(value, "sourceExperimentId", label),
    rubricVersion: stringField(value, "rubricVersion", label),
    completedConversations: nonNegativeNumber(value, "completedConversations", label),
    allDimensionsPassed: nonNegativeNumber(value, "allDimensionsPassed", label),
    limitations: [stringField(value, "interpretationBoundary", label)],
  };

  return buildPhaseBEvidenceInputs(input);
}

export function buildPhaseCArtifactInputs(artifact: unknown): ResearchAdapterInput[] {
  const value = record(artifact, "phase C artifact");
  const label = "phase C artifact";
  const schemaVersion = stringField(value, "schemaVersion", label);
  if (schemaVersion !== "wp5-phase-c-aggregate-v1") {
    throw new Error(`${label}.schemaVersion is unsupported: ${schemaVersion}`);
  }
  if (!Array.isArray(value.conditions) || value.conditions.length === 0) {
    throw new Error(`${label}.conditions must contain at least one condition`);
  }

  return buildPhaseCEvidenceInputs(value as unknown as PhaseCAggregate);
}

export function preflightArtifactInputs(inputs: ResearchAdapterInput[]): ArtifactPreflightResult {
  const supportedByGenericGate: string[] = [];
  const insufficientByGenericGate: Array<{ rcId: string; missingEvidence: string[] }> = [];

  for (const input of inputs) {
    const gate = validateResearchAdapterInput(input);
    if (gate.status === "supported") {
      supportedByGenericGate.push(input.rcId);
    } else {
      insufficientByGenericGate.push({ rcId: input.rcId, missingEvidence: gate.missingEvidence });
    }
  }

  return {
    rcIds: inputs.map((input) => input.rcId),
    inputs,
    supportedByGenericGate,
    insufficientByGenericGate,
  };
}

export function preflightLocalEvidence(counts: LocalEvidenceCounts): LocalEvidencePreflightItem[] {
  const inventoryMissing = [
    ...(counts.inventorySnapshots > 0 ? [] : ["inventory snapshot rows"]),
    ...(counts.hasInventoryCohort ? [] : ["locked inventory cohort and source linkage"]),
  ];
  const bookingMissing = [
    ...(counts.dashboardEvents > 0 ? [] : ["dashboard event rows"]),
    ...(counts.hasEligibleCycleDenominator ? [] : ["eligible-cycle denominator"]),
    ...(counts.hasEventTaxonomy ? [] : ["interested/attempted event taxonomy coverage"]),
  ];
  const modelMissing = [
    ...(counts.modelRuns > 0 ? [] : ["model run rows"]),
    ...(counts.hasModelBaseline ? [] : ["production baseline/comparison run"]),
    ...(counts.hasModelCostMetrics ? [] : ["complete cost metrics"]),
    ...(counts.hasModelQualityScores ? [] : ["quality scores per model-role condition"]),
  ];

  return [
    {
      rcId: "RC-09",
      canRunAuto: counts.inventorySnapshots > 0,
      evidenceStatus: inventoryMissing.length === 0 ? "supported" : "insufficient",
      missingEvidence: inventoryMissing,
    },
    {
      rcId: "RC-10",
      canRunAuto: counts.dashboardEvents > 0,
      evidenceStatus: bookingMissing.length === 0 ? "supported" : "insufficient",
      missingEvidence: bookingMissing,
    },
    {
      rcId: "RC-11",
      canRunAuto: counts.modelRuns > 0,
      evidenceStatus: modelMissing.length === 0 ? "supported" : "insufficient",
      missingEvidence: modelMissing,
    },
  ];
}
