import { researchCaseRegistry } from "./research-evidence-registry.ts";
import type { ResearchAdapterInput } from "./research-evidence-adapters.ts";

export type SupportingResearchEvidenceInput = {
  rcId: string;
  value: unknown;
  recordCount: number;
  denominator: string | null;
  sourceRef: string;
  limitation: string;
  protocolVersion: string;
  evidenceType?: string;
};

/**
 * Explicitly maps every supporting RC (12–35) to the registry contract.
 * It never invents a metric value; the caller must provide the evaluator output.
 */
export function buildSupportingResearchEvidenceInput(
  params: SupportingResearchEvidenceInput,
): ResearchAdapterInput {
  if (!/^RC-(?:1[2-9]|2[0-9]|3[0-5])$/.test(params.rcId)) {
    throw new Error(`supporting adapter only accepts RC-12 through RC-35: ${params.rcId}`);
  }
  const researchCase = researchCaseRegistry().find((item) => item.id === params.rcId);
  if (!researchCase) throw new Error(`unknown research case: ${params.rcId}`);
  return {
    rcId: params.rcId,
    metricName: researchCase.metric,
    evidenceType: params.evidenceType ?? "historical_evaluation",
    sourceTable: researchCase.sourceTables[0] ?? "research_evidence_records",
    sourceRef: params.sourceRef,
    value: params.value,
    recordCount: params.recordCount,
    denominator: params.denominator,
    limitation: params.limitation,
    protocolVersion: params.protocolVersion,
  };
}
