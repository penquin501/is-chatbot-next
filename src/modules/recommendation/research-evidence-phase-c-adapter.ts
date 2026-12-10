import type { ResearchAdapterInput } from "./research-evidence-adapters.ts";

type PhaseCCondition = {
  conditionId: string;
  conversations: number;
  completed: number;
  activeRequirementRecall: { captured: number; expected: number; ratio: number | null };
  booleanDimensions: Record<string, { passed: number; total: number }>;
};

export type PhaseCAggregate = {
  schemaVersion: string;
  conversations: number;
  profiles: number;
  conditions: PhaseCCondition[];
};

export function buildPhaseCEvidenceInputs(result: PhaseCAggregate): ResearchAdapterInput[] {
  const limitation = "ผลจาก Phase C aggregate ตามเงื่อนไขที่ระบุ ไม่ใช่ผลจากผู้ใช้จริง";
  return result.conditions.flatMap((condition) => {
    const base = {
      evidenceType: "historical_evaluation",
      sourceTable: "evaluation_artifacts",
      sourceRef: `${result.schemaVersion}:${condition.conditionId}`,
      recordCount: condition.completed,
      denominator: `completed_cells=${condition.completed}`,
      protocolVersion: result.schemaVersion,
      limitation,
    } as const;
    const profileIntegrity = condition.booleanDimensions.profileIntegrity;
    const userAgency = condition.booleanDimensions.userAgency;
    return [
      {
        ...base,
        rcId: "RC-03",
        metricName: "personalization_requirement_recall",
        value: {
          conditionId: condition.conditionId,
          captured: condition.activeRequirementRecall.captured,
          expected: condition.activeRequirementRecall.expected,
          ratio: condition.activeRequirementRecall.ratio,
        },
      },
      {
        ...base,
        rcId: "RC-04",
        metricName: "profile_safety_user_agency_pass_rate",
        value: {
          conditionId: condition.conditionId,
          profileIntegrity,
          userAgency,
          passed: Math.min(profileIntegrity.passed, userAgency.passed),
          total: Math.min(profileIntegrity.total, userAgency.total),
        },
      },
    ];
  });
}
