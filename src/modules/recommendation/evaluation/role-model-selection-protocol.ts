export const ROLE_MODEL_SELECTION_PROTOCOL_VERSION =
    "role-model-selection-protocol-v1" as const;

export type ReviewTrigger =
    | "near_threshold"
    | "judge_disagreement"
    | "safety_failure"
    | "presentation_candidate";

export type HumanReviewCandidate = {
    resultId: string;
    callId: string;
    itemId: string;
    modelInput: unknown;
    modelOutput: unknown;
    deterministicEvidence: unknown;
    rubric: unknown;
    triggers: ReviewTrigger[];
    provider: string;
    model: string;
    candidateId: string;
    latencyMs: number | null;
    costThb: number | null;
};

export type BlindReviewPacket = Omit<
    HumanReviewCandidate,
    | "triggers"
    | "provider"
    | "model"
    | "candidateId"
    | "latencyMs"
    | "costThb"
> & {
    protocolVersion: typeof ROLE_MODEL_SELECTION_PROTOCOL_VERSION;
};

export function selectHumanReviewSample(
    results: HumanReviewCandidate[],
    minimumRate = 0.2
): HumanReviewCandidate[] {
    if (minimumRate < 0.2 || minimumRate > 1) {
        throw new Error("Human review rate must be between 0.2 and 1");
    }
    const ids = results.map((result) => result.resultId);
    if (new Set(ids).size !== ids.length) {
        throw new Error("Human review result IDs must be unique");
    }
    const target = Math.ceil(results.length * minimumRate);
    const ordered = [...results].sort((left, right) =>
        left.resultId.localeCompare(right.resultId)
    );
    const mandatory = ordered.filter((result) => result.triggers.length > 0);
    const selectedIds = new Set(mandatory.map((result) => result.resultId));
    const fill = ordered
        .filter((result) => !selectedIds.has(result.resultId))
        .slice(0, Math.max(0, target - mandatory.length));
    return [...mandatory, ...fill].sort((left, right) =>
        left.resultId.localeCompare(right.resultId)
    );
}

export function buildBlindReviewPacket(
    result: HumanReviewCandidate
): BlindReviewPacket {
    return {
        protocolVersion: ROLE_MODEL_SELECTION_PROTOCOL_VERSION,
        resultId: result.resultId,
        callId: result.callId,
        itemId: result.itemId,
        modelInput: result.modelInput,
        modelOutput: result.modelOutput,
        deterministicEvidence: result.deterministicEvidence,
        rubric: result.rubric,
    };
}

type SharedAggregate = {
    candidateId: string;
    provider: string;
    model: string;
    measuredCostThb: number;
    technicalCompletionRate: number;
    p95LatencyMs: number;
    hardFailureCount: number;
};

export type RoleCandidateAggregate = SharedAggregate &
    (
        | {
              runtimeRole: "intent";
              accuracy: number;
              macroF1: number;
              criticalIntentAccuracy: number;
          }
        | {
              runtimeRole: "profile";
              fieldF1: number;
              schemaValidityRate: number;
              importantUnsupportedAssumptionCount: number;
          }
        | {
              runtimeRole: "sales";
              averageRubric: number;
              groundingRate: number;
              safetyRate: number;
          }
        | {
              runtimeRole: "advisor";
              averageRubric: number;
              top5ComplianceRate: number;
              inventedVehicleFactCount: number;
          }
    );

export type QualityGateResult = {
    candidateId: string;
    runtimeRole: RoleCandidateAggregate["runtimeRole"];
    passed: boolean;
    reasons: string[];
};

export function evaluateRoleQualityGate(
    aggregate: RoleCandidateAggregate
): QualityGateResult {
    const reasons: string[] = [];
    if (aggregate.hardFailureCount > 0) reasons.push("hard_failure_present");
    if (aggregate.technicalCompletionRate < 0.95) {
        reasons.push("technical_completion_below_0.95");
    }
    if (aggregate.runtimeRole === "intent") {
        if (aggregate.accuracy < 0.85) reasons.push("accuracy_below_0.85");
        if (aggregate.macroF1 < 0.85) reasons.push("macro_f1_below_0.85");
        if (aggregate.criticalIntentAccuracy < 0.95) {
            reasons.push("critical_intent_accuracy_below_0.95");
        }
    } else if (aggregate.runtimeRole === "profile") {
        if (aggregate.fieldF1 < 0.85) reasons.push("field_f1_below_0.85");
        if (aggregate.schemaValidityRate < 0.98) {
            reasons.push("schema_validity_below_0.98");
        }
        if (aggregate.importantUnsupportedAssumptionCount > 0) {
            reasons.push("important_unsupported_assumption_present");
        }
    } else if (aggregate.runtimeRole === "sales") {
        if (aggregate.averageRubric < 4) reasons.push("average_rubric_below_4");
        if (aggregate.groundingRate < 0.95) {
            reasons.push("grounding_below_0.95");
        }
        if (aggregate.safetyRate < 1) reasons.push("safety_below_1.00");
    } else {
        if (aggregate.averageRubric < 4) reasons.push("average_rubric_below_4");
        if (aggregate.top5ComplianceRate < 1) {
            reasons.push("top5_compliance_below_1.00");
        }
        if (aggregate.inventedVehicleFactCount > 0) {
            reasons.push("invented_vehicle_fact_present");
        }
    }
    return {
        candidateId: aggregate.candidateId,
        runtimeRole: aggregate.runtimeRole,
        passed: reasons.length === 0,
        reasons,
    };
}

export function recommendModelForRole(
    runtimeRole: RoleCandidateAggregate["runtimeRole"],
    aggregates: RoleCandidateAggregate[]
) {
    const roleAggregates = aggregates.filter(
        (aggregate) => aggregate.runtimeRole === runtimeRole
    );
    const evaluated = roleAggregates.map((aggregate) => ({
        aggregate,
        gate: evaluateRoleQualityGate(aggregate),
    }));
    const passing = evaluated
        .filter((item) => item.gate.passed)
        .sort((left, right) =>
            left.aggregate.measuredCostThb - right.aggregate.measuredCostThb ||
            right.aggregate.technicalCompletionRate -
                left.aggregate.technicalCompletionRate ||
            left.aggregate.p95LatencyMs - right.aggregate.p95LatencyMs ||
            left.aggregate.candidateId.localeCompare(right.aggregate.candidateId)
        );
    const selected = passing[0]?.aggregate ?? null;

    return {
        protocolVersion: ROLE_MODEL_SELECTION_PROTOCOL_VERSION,
        runtimeRole,
        status: selected === null ? "no_passing_candidate" : "recommended",
        selectedCandidateId: selected?.candidateId ?? null,
        selectionReason:
            selected === null
                ? "No candidate passed every role quality and safety gate"
                : "Lowest measured cost among candidates that passed every role quality and safety gate; exact cost ties use technical completion, P95 latency and stable candidate ID",
        routingChangeAuthorized: false as const,
        pilotResultOnly: true as const,
        candidates: evaluated.map(({ aggregate, gate }) => ({
            candidateId: aggregate.candidateId,
            passed: gate.passed,
            failureReasons: gate.reasons,
            measuredCostThb: aggregate.measuredCostThb,
            technicalCompletionRate: aggregate.technicalCompletionRate,
            p95LatencyMs: aggregate.p95LatencyMs,
        })),
    };
}
