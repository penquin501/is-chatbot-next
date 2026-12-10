import type { ResearchAdapterInput } from "./research-evidence-adapters.ts";

type Common = {
  sourceTable: string;
  sourceRef: string;
  recordCount: number;
  denominator: string | null;
  value: unknown;
  limitation: string;
  protocolVersion: string;
  evidenceType?: string;
};

function input(rcId: string, metricName: string, common: Common): ResearchAdapterInput {
  return { rcId, metricName, evidenceType: common.evidenceType ?? "historical_evaluation", ...common };
}

export function buildRc06RuntimeInput(common: Common): ResearchAdapterInput {
  return input("RC-06", "runtime_reproducibility", common);
}

export function buildRc07AgreementInput(common: Common): ResearchAdapterInput {
  return input("RC-07", "human_evaluator_agreement", common);
}

export function buildRc08SynthesisInput(common: Common): ResearchAdapterInput {
  return input("RC-08", "evidence_backed_synthesis", common);
}

export function buildRc09InventoryInput(common: Common): ResearchAdapterInput {
  return input("RC-09", "inventory_candidate_validity", common);
}
