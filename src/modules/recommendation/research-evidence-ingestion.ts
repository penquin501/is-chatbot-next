import { ingestResearchEvidenceBatch, type ResearchAdapterInput } from "./research-evidence-adapters.ts";
import { buildPhaseAEvidenceInputs, type PhaseAResult } from "./research-evidence-phase-adapters.ts";
import { buildPhaseBEvidenceInputs, type PhaseBResult } from "./research-evidence-phase-adapters.ts";
import { buildPhaseCEvidenceInputs } from "./research-evidence-phase-c-adapter.ts";

type Queryable = {
  query<T extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: unknown[]): Promise<{ rows: T[] }>;
};

type PhaseCAggregate = Parameters<typeof buildPhaseCEvidenceInputs>[0];

export type ResearchEvidenceIngestionInput = {
  phaseA?: PhaseAResult;
  phaseB?: PhaseBResult;
  phaseC?: PhaseCAggregate;
  additional?: ResearchAdapterInput[];
};

export async function ingestResearchEvaluationResults(
  database: Queryable,
  input: ResearchEvidenceIngestionInput,
) {
  const records: ResearchAdapterInput[] = [
    ...(input.phaseA ? buildPhaseAEvidenceInputs(input.phaseA) : []),
    ...(input.phaseB ? buildPhaseBEvidenceInputs(input.phaseB) : []),
    ...(input.phaseC ? buildPhaseCEvidenceInputs(input.phaseC) : []),
    ...(input.additional ?? []),
  ];

  if (records.length === 0) {
    throw new Error("research evidence ingestion requires at least one evaluator result");
  }

  const results = await ingestResearchEvidenceBatch(database, records);
  return {
    attempted: results.length,
    supported: results.filter((item) => item.gate.status === "supported").length,
    insufficient: results.filter((item) => item.gate.status === "insufficient").length,
    records: results,
  };
}
