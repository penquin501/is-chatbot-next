import {
    ROLE_MODEL_CANDIDATES,
    buildRoleEvaluationPilotManifest,
    type RoleEvaluationTokenEstimate,
    type RoleModelCandidate,
} from "./role-evaluation-manifest.ts";
import { buildRoleEvaluationPilotCallPlan } from "./role-evaluation-pilot.ts";

export const ROLE_EVALUATION_PREFLIGHT_VERSION =
    "role-evaluation-preflight-v1" as const;

export type CandidateReadinessStatus =
    | "ready"
    | "deferred_access_check"
    | "pricing_missing"
    | "local_model_missing";

const OUTPUT_TOKEN_CEILING_BY_ROLE = {
    intent: 8,
    profile: 1_200,
    sales: 1_200,
    advisor: 2_800,
} as const;

function estimateInputTokens(value: unknown): number {
    // Planning estimate only: UTF-8 bytes / 3, rounded up, plus a 25% prompt reserve.
    const serializedBytes = Buffer.byteLength(JSON.stringify(value), "utf8");
    return Math.ceil((serializedBytes / 3) * 1.25);
}

export function buildPilotTokenEstimates(): Record<
    string,
    RoleEvaluationTokenEstimate
> {
    return Object.fromEntries(
        buildRoleEvaluationPilotCallPlan().map((call) => [
            call.callId,
            {
                inputTokens: estimateInputTokens(call.modelInput),
                outputTokens: OUTPUT_TOKEN_CEILING_BY_ROLE[call.runtimeRole],
            },
        ])
    );
}

function readinessStatus(
    candidate: RoleModelCandidate,
    installedLocalModels: Set<string>
): CandidateReadinessStatus {
    if (candidate.apiPricing === null) return "pricing_missing";
    if (candidate.provider === "ollama") {
        return installedLocalModels.has(candidate.model)
            ? "ready"
            : "local_model_missing";
    }
    return "deferred_access_check";
}

export function buildRoleEvaluationPreflight(options: {
    hardLimitThb: number;
    usdToThb: number;
    exchangeRateVersion: string;
    installedLocalModels?: string[];
    candidates?: RoleModelCandidate[];
}) {
    const candidates = options.candidates ?? ROLE_MODEL_CANDIDATES;
    const installedLocalModels = new Set(options.installedLocalModels ?? []);
    const tokenEstimateByBaseCallId = buildPilotTokenEstimates();
    const manifest = buildRoleEvaluationPilotManifest({
        candidates,
        hardLimitThb: options.hardLimitThb,
        usdToThb: options.usdToThb,
        exchangeRateVersion: options.exchangeRateVersion,
        tokenEstimateByBaseCallId,
    });
    const models = candidates.map((candidate) => ({
        candidateId: candidate.candidateId,
        provider: candidate.provider,
        model: candidate.model,
        status: readinessStatus(candidate, installedLocalModels),
        pricingVersion: candidate.apiPricing?.version ?? null,
        pricingSourceUrl: candidate.apiPricing?.sourceUrl ?? null,
        pricingCheckedAt: candidate.apiPricing?.checkedAt ?? null,
        pricingValidThrough: candidate.apiPricing?.validThrough ?? null,
    }));

    return {
        schemaVersion: ROLE_EVALUATION_PREFLIGHT_VERSION,
        generatedMode: "offline_preflight" as const,
        providerCalls: 0 as const,
        tokenEstimateMethod:
            "utf8-bytes-divided-by-3-plus-25-percent-prompt-reserve; output-runtime-ceilings-v1",
        modelCount: models.length,
        statusSummary: {
            ready: models.filter((model) => model.status === "ready").length,
            deferredAccessCheck: models.filter(
                (model) => model.status === "deferred_access_check"
            ).length,
            pricingMissing: models.filter(
                (model) => model.status === "pricing_missing"
            ).length,
            localModelMissing: models.filter(
                (model) => model.status === "local_model_missing"
            ).length,
        },
        models,
        budget: {
            plannedCalls: manifest.plannedCalls,
            estimatedCostThb: manifest.estimatedCostThb,
            hardLimitThb: manifest.hardLimitThb,
            status: manifest.budgetStatus,
            unknownCostCalls: manifest.unknownCostCalls,
        },
        tokenEstimateByBaseCallId,
    };
}
