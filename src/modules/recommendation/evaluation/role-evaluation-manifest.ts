import { z } from "zod";

import {
    buildRoleEvaluationPilotCallPlan,
    type PilotCallDefinition,
} from "./role-evaluation-pilot.ts";

export const ROLE_EVALUATION_MANIFEST_VERSION =
    "role-evaluation-pilot-manifest-v1" as const;

const checkpointStatusSchema = z.enum([
    "pending",
    "completed",
    "failed",
    "skipped",
]);

export type RoleModelCandidate = {
    candidateId: string;
    provider: "openai" | "anthropic" | "ollama" | "google";
    model: string;
    apiPricing: {
        inputUsdPerMillionTokens: number;
        outputUsdPerMillionTokens: number;
        version: string;
        sourceUrl: string;
        checkedAt: string;
        validThrough?: string;
    } | null;
};

export const ROLE_EVALUATION_BASELINE = {
    candidateId: "openai-baseline",
    provider: "openai" as const,
    model: "gpt-5.6-luna",
} as const;

export const ROLE_MODEL_CANDIDATES: RoleModelCandidate[] = [
    {
        candidateId: "openai-terra",
        provider: "openai",
        model: "gpt-6.1-terra",
        apiPricing: {
            inputUsdPerMillionTokens: 0.2,
            outputUsdPerMillionTokens: 1.25,
            version: "openai-2026-08-08",
            sourceUrl: "https://developers.openai.com/api/docs/models/gpt-5.4-nano",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "openai-sol",
        provider: "openai",
        model: "gpt-6.1-sol",
        apiPricing: {
            inputUsdPerMillionTokens: 0.75,
            outputUsdPerMillionTokens: 4.5,
            version: "openai-2026-08-08",
            sourceUrl: "https://developers.openai.com/api/docs/models/gpt-5.4-mini",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "openai-astra",
        provider: "openai",
        model: "gpt-6-astra",
        apiPricing: {
            inputUsdPerMillionTokens: 2.5,
            outputUsdPerMillionTokens: 15,
            version: "openai-2026-08-08",
            sourceUrl: "https://developers.openai.com/api/docs/models/gpt-5.4",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "anthropic-haiku",
        provider: "anthropic",
        model: "claude-haiku-4-5-20251001",
        apiPricing: {
            inputUsdPerMillionTokens: 1,
            outputUsdPerMillionTokens: 5,
            version: "anthropic-2026-08-08",
            sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "anthropic-sonnet",
        provider: "anthropic",
        model: "claude-sonnet-5",
        apiPricing: {
            inputUsdPerMillionTokens: 2,
            outputUsdPerMillionTokens: 10,
            version: "anthropic-introductory-2026-08-08",
            sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
            checkedAt: "2026-08-08",
            validThrough: "2026-08-31",
        },
    },
    {
        candidateId: "anthropic-opus",
        provider: "anthropic",
        model: "claude-opus-5",
        apiPricing: {
            inputUsdPerMillionTokens: 5,
            outputUsdPerMillionTokens: 25,
            version: "anthropic-2026-08-08",
            sourceUrl: "https://platform.claude.com/docs/en/about-claude/pricing",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "ollama-qwen-2b",
        provider: "ollama",
        model: "qwen3.5:2b",
        apiPricing: {
            inputUsdPerMillionTokens: 0,
            outputUsdPerMillionTokens: 0,
            version: "ollama-local-api-cost-v1",
            sourceUrl: "https://ollama.com/library/qwen3.5",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "ollama-qwen-4b",
        provider: "ollama",
        model: "qwen3.5:4b",
        apiPricing: {
            inputUsdPerMillionTokens: 0,
            outputUsdPerMillionTokens: 0,
            version: "ollama-local-api-cost-v1",
            sourceUrl: "https://ollama.com/library/qwen3.5",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "ollama-qwen-9b",
        provider: "ollama",
        model: "qwen3.5:9b",
        apiPricing: {
            inputUsdPerMillionTokens: 0,
            outputUsdPerMillionTokens: 0,
            version: "ollama-local-api-cost-v1",
            sourceUrl: "https://ollama.com/library/qwen3.5",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "google-flash",
        provider: "google",
        model: "gemini-3.6-flash",
        apiPricing: {
            inputUsdPerMillionTokens: 0.3,
            outputUsdPerMillionTokens: 2.5,
            version: "google-2026-08-08",
            sourceUrl: "https://ai.google.dev/gemini-api/docs/pricing",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "google-next-flash",
        provider: "google",
        model: "gemini-3.7-flash",
        apiPricing: {
            inputUsdPerMillionTokens: 1.5,
            outputUsdPerMillionTokens: 9,
            version: "google-2026-08-08",
            sourceUrl: "https://ai.google.dev/gemini-api/docs/pricing",
            checkedAt: "2026-08-08",
        },
    },
    {
        candidateId: "google-next-flash-latest",
        provider: "google",
        model: "gemini-3.8-flash",
        apiPricing: {
            inputUsdPerMillionTokens: 1.5,
            outputUsdPerMillionTokens: 7.5,
            version: "google-2026-08-08",
            sourceUrl: "https://ai.google.dev/gemini-api/docs/pricing",
            checkedAt: "2026-08-08",
        },
    },
];

export type RoleEvaluationTokenEstimate = {
    inputTokens: number;
    outputTokens: number;
};

export type RoleEvaluationCheckpoint = {
    callId: string;
    status: z.infer<typeof checkpointStatusSchema>;
};

export type RoleEvaluationManifestCall = PilotCallDefinition & {
    executionCallId: string;
    candidateId: string;
    provider: RoleModelCandidate["provider"];
    model: string;
    checkpointStatus: z.infer<typeof checkpointStatusSchema>;
    estimatedCostThb: number | null;
    pricingStatus: "available" | "pricing_unavailable" | "token_estimate_unavailable";
};

type BuildManifestOptions = {
    candidates?: RoleModelCandidate[];
    hardLimitThb: number;
    usdToThb: number;
    exchangeRateVersion: string;
    tokenEstimateByBaseCallId?: Record<string, RoleEvaluationTokenEstimate>;
    checkpoints?: RoleEvaluationCheckpoint[];
};

function assertCandidateRegistry(candidates: RoleModelCandidate[]): void {
    if (candidates.length === 0) throw new Error("At least one model candidate is required");
    const ids = candidates.map((candidate) => candidate.candidateId);
    if (new Set(ids).size !== ids.length) throw new Error("Model candidate IDs must be unique");
    for (const candidate of candidates) {
        if (candidate.provider === "ollama" && candidate.apiPricing === null) {
            throw new Error(`Local model ${candidate.model} must declare zero API pricing`);
        }
    }
}

function assertCheckpoints(
    validCallIds: Set<string>,
    checkpoints: RoleEvaluationCheckpoint[]
): Map<string, RoleEvaluationCheckpoint["status"]> {
    const parsed = checkpoints.map((checkpoint) =>
        z
            .object({ callId: z.string().min(1), status: checkpointStatusSchema })
            .strict()
            .parse(checkpoint)
    );
    const ids = parsed.map((checkpoint) => checkpoint.callId);
    if (new Set(ids).size !== ids.length) throw new Error("Checkpoint call IDs must be unique");
    for (const checkpoint of parsed) {
        if (!validCallIds.has(checkpoint.callId)) {
            throw new Error(`Unknown checkpoint call ID: ${checkpoint.callId}`);
        }
    }
    return new Map(parsed.map((checkpoint) => [checkpoint.callId, checkpoint.status]));
}

function calculateCostThb(
    pricing: NonNullable<RoleModelCandidate["apiPricing"]>,
    estimate: RoleEvaluationTokenEstimate,
    usdToThb: number
): number {
    const usd =
        (estimate.inputTokens / 1_000_000) * pricing.inputUsdPerMillionTokens +
        (estimate.outputTokens / 1_000_000) * pricing.outputUsdPerMillionTokens;
    return usd * usdToThb;
}

export function buildRoleEvaluationPilotManifest(options: BuildManifestOptions) {
    const candidates = options.candidates ?? ROLE_MODEL_CANDIDATES;
    if (options.hardLimitThb <= 0) throw new Error("hardLimitThb must be positive");
    if (options.usdToThb <= 0) throw new Error("usdToThb must be positive");
    if (!options.exchangeRateVersion.trim()) throw new Error("exchangeRateVersion is required");
    assertCandidateRegistry(candidates);

    const baseCalls = buildRoleEvaluationPilotCallPlan();
    const callDrafts = candidates.flatMap((candidate) =>
        baseCalls.map((call) => ({
            ...call,
            executionCallId: `${ROLE_EVALUATION_MANIFEST_VERSION}:${candidate.candidateId}:${call.callId}`,
            candidateId: candidate.candidateId,
            provider: candidate.provider,
            model: candidate.model,
            candidatePricing: candidate.apiPricing,
        }))
    );
    const callIds = callDrafts.map((call) => call.executionCallId);
    if (new Set(callIds).size !== callIds.length) {
        throw new Error("Manifest execution call IDs must be unique");
    }
    const checkpointByCallId = assertCheckpoints(
        new Set(callIds),
        options.checkpoints ?? []
    );

    const calls: RoleEvaluationManifestCall[] = callDrafts.map((call) => {
        const estimate = options.tokenEstimateByBaseCallId?.[call.callId];
        const pricingStatus = call.candidatePricing === null
            ? "pricing_unavailable"
            : estimate === undefined
                ? "token_estimate_unavailable"
                : "available";
        return {
            callId: call.callId,
            itemId: call.itemId,
            task: call.task,
            runtimeRole: call.runtimeRole,
            turnIndex: call.turnIndex,
            modelInput: call.modelInput,
            executionCallId: call.executionCallId,
            candidateId: call.candidateId,
            provider: call.provider,
            model: call.model,
            checkpointStatus: checkpointByCallId.get(call.executionCallId) ?? "pending",
            estimatedCostThb:
                pricingStatus === "available"
                    ? calculateCostThb(call.candidatePricing!, estimate!, options.usdToThb)
                    : null,
            pricingStatus,
        };
    });

    const unknownCostCalls = calls.filter((call) => call.estimatedCostThb === null);
    const estimatedCostThb = unknownCostCalls.length === 0
        ? calls.reduce((total, call) => total + (call.estimatedCostThb ?? 0), 0)
        : null;
    const budgetStatus = unknownCostCalls.length > 0
        ? "blocked_unknown_cost"
        : estimatedCostThb! > options.hardLimitThb
            ? "blocked_over_budget"
            : "within_budget";

    return {
        schemaVersion: ROLE_EVALUATION_MANIFEST_VERSION,
        datasetVersion: "role-evaluation-items-v1",
        pilotVersion: "role-model-pilot-v1",
        generatedMode: "dry_run" as const,
        providerCalls: 0 as const,
        modelCount: candidates.length,
        itemCount: 8 as const,
        callsPerModel: baseCalls.length,
        plannedCalls: calls.length,
        hardLimitThb: options.hardLimitThb,
        usdToThb: options.usdToThb,
        exchangeRateVersion: options.exchangeRateVersion,
        estimatedCostThb,
        unknownCostCalls: unknownCostCalls.length,
        budgetStatus,
        checkpointSummary: {
            pending: calls.filter((call) => call.checkpointStatus === "pending").length,
            completed: calls.filter((call) => call.checkpointStatus === "completed").length,
            failed: calls.filter((call) => call.checkpointStatus === "failed").length,
            skipped: calls.filter((call) => call.checkpointStatus === "skipped").length,
        },
        resumableCallIds: calls
            .filter((call) => call.checkpointStatus === "pending")
            .map((call) => call.executionCallId),
        calls,
    };
}
