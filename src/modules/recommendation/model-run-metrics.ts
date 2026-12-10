import type { QueryResultRow } from "pg";

import type {
    RecommendationChatModel,
    RecommendationModelConfig,
} from "./chat-model-factory.ts";
import { getModelRunContext } from "./model-run-context.ts";

type UsageMetadata = {
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
};

export type ModelRunMetric = {
    runId: string;
    sessionId: string;
    experimentId: string | null;
    role: RecommendationModelConfig["role"];
    provider: RecommendationModelConfig["provider"];
    model: string;
    startedAt: string;
    latencyMs: number;
    status: "success" | "error" | "blocked";
    fallbackUsed: boolean;
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
    estimatedCostUsd: number | null;
    estimatedCostThb: number | null;
    pricingVersion: string | null;
    exchangeRateVersion: string | null;
    errorCode: string | null;
};

type Queryable = {
    query<T extends QueryResultRow = QueryResultRow>(
        text: string,
        values?: unknown[]
    ): Promise<{ rows: T[] }>;
};

type InstrumentationDependencies = {
    env?: NodeJS.ProcessEnv;
    database?: Queryable;
    nowMs?: () => number;
    nowIso?: () => string;
    createRunId?: () => string;
};

function createLazyDatabase(): Queryable {
    return {
        async query<T extends QueryResultRow = QueryResultRow>(
            text: string,
            values?: unknown[]
        ) {
            const { getDatabase } = await import("../../lib/database.ts");
            return getDatabase().query<T>(text, values);
        },
    };
}

type Pricing = {
    inputUsdPerMillion: number;
    outputUsdPerMillion: number;
    version: string;
};

const PRICING: Record<string, Pricing> = {
    "openai:gpt-4o-mini": {
        inputUsdPerMillion: 0.15,
        outputUsdPerMillion: 0.6,
        version: "openai-gpt-4o-mini-2026-07-29",
    },
    "openai:gpt-5.6-luna": {
        inputUsdPerMillion: 1,
        outputUsdPerMillion: 6,
        version: "openai-gpt-5.6-luna-2026-07-29",
    },
    "anthropic:claude-sonnet-5": {
        inputUsdPerMillion: 2,
        outputUsdPerMillion: 10,
        version: "anthropic-claude-sonnet-5-intro-2026-07-29",
    },
    "openai:gpt-6.1-terra": {
        inputUsdPerMillion: 0.2,
        outputUsdPerMillion: 1.25,
        version: "openai-2026-08-08",
    },
    "openai:gpt-6.1-sol": {
        inputUsdPerMillion: 0.75,
        outputUsdPerMillion: 4.5,
        version: "openai-2026-08-08",
    },
    "openai:gpt-6-astra": {
        inputUsdPerMillion: 2.5,
        outputUsdPerMillion: 15,
        version: "openai-2026-08-08",
    },
    "anthropic:claude-haiku-4-5-20251001": {
        inputUsdPerMillion: 1,
        outputUsdPerMillion: 5,
        version: "anthropic-2026-08-08",
    },
    "anthropic:claude-opus-5": {
        inputUsdPerMillion: 5,
        outputUsdPerMillion: 25,
        version: "anthropic-2026-08-08",
    },
    "openrouter:qwen/qwen3-235b-a22b-2507": {
        inputUsdPerMillion: 0.09,
        outputUsdPerMillion: 0.55,
        version: "openrouter-qwen3-235b-a22b-2507-2026-07-29",
    },
    "google:gemini-3.6-flash": {
        inputUsdPerMillion: 0.3,
        outputUsdPerMillion: 2.5,
        version: "google-2026-08-08",
    },
    "google:gemini-3.7-flash": {
        inputUsdPerMillion: 1.5,
        outputUsdPerMillion: 9,
        version: "google-2026-08-08",
    },
    "google:gemini-3.8-flash": {
        inputUsdPerMillion: 1.5,
        outputUsdPerMillion: 7.5,
        version: "google-2026-08-08",
    },
};

export class ModelRunBudgetExceededError extends Error {
    readonly code = "experiment_budget_exceeded";

    constructor() {
        super("experimental model budget is exhausted");
        this.name = "ModelRunBudgetExceededError";
    }
}

export class ModelRunPricingUnavailableError extends Error {
    readonly code = "experiment_pricing_unavailable";

    constructor() {
        super("pricing is required before a paid experimental call");
        this.name = "ModelRunPricingUnavailableError";
    }
}

function finiteNonNegative(value: unknown): number | null {
    return typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0
        ? value
        : null;
}

export function extractModelUsage(response: unknown): UsageMetadata {
    if (!response || typeof response !== "object") {
        return { inputTokens: null, outputTokens: null, totalTokens: null };
    }
    const record = response as Record<string, unknown>;
    const usage =
        record.usage_metadata && typeof record.usage_metadata === "object"
            ? (record.usage_metadata as Record<string, unknown>)
            : {};
    const responseMetadata =
        record.response_metadata &&
        typeof record.response_metadata === "object"
            ? (record.response_metadata as Record<string, unknown>)
            : {};
    const tokenUsage =
        responseMetadata.tokenUsage &&
        typeof responseMetadata.tokenUsage === "object"
            ? (responseMetadata.tokenUsage as Record<string, unknown>)
            : {};

    const inputTokens =
        finiteNonNegative(usage.input_tokens) ??
        finiteNonNegative(tokenUsage.promptTokens);
    const outputTokens =
        finiteNonNegative(usage.output_tokens) ??
        finiteNonNegative(tokenUsage.completionTokens);
    const totalTokens =
        finiteNonNegative(usage.total_tokens) ??
        finiteNonNegative(tokenUsage.totalTokens) ??
        (inputTokens !== null && outputTokens !== null
            ? inputTokens + outputTokens
            : null);

    return { inputTokens, outputTokens, totalTokens };
}

function pricingFor(config: RecommendationModelConfig): Pricing | null {
    if (config.provider === "ollama") {
        return {
            inputUsdPerMillion: 0,
            outputUsdPerMillion: 0,
            version: "local-api-zero-cost-1",
        };
    }
    return PRICING[`${config.provider}:${config.model}`] ?? null;
}

function estimateCost(params: {
    config: RecommendationModelConfig;
    usage: UsageMetadata;
    env: NodeJS.ProcessEnv;
}) {
    const pricing = pricingFor(params.config);
    if (
        !pricing ||
        params.usage.inputTokens === null ||
        params.usage.outputTokens === null
    ) {
        return {
            estimatedCostUsd:
                params.config.provider === "ollama" ? 0 : null,
            estimatedCostThb:
                params.config.provider === "ollama" ? 0 : null,
            pricingVersion: pricing?.version ?? null,
            exchangeRateVersion: null,
        };
    }

    const estimatedCostUsd =
        (params.usage.inputTokens / 1_000_000) *
            pricing.inputUsdPerMillion +
        (params.usage.outputTokens / 1_000_000) *
            pricing.outputUsdPerMillion;
    const usdToThb = Number(params.env.MODEL_RUN_USD_TO_THB);
    const hasExchangeRate = Number.isFinite(usdToThb) && usdToThb > 0;

    return {
        estimatedCostUsd,
        estimatedCostThb: hasExchangeRate
            ? estimatedCostUsd * usdToThb
            : null,
        pricingVersion: pricing.version,
        exchangeRateVersion: hasExchangeRate
            ? params.env.MODEL_RUN_EXCHANGE_RATE_VERSION?.trim() || null
            : null,
    };
}

async function insertMetric(
    metric: ModelRunMetric,
    database: Queryable
): Promise<void> {
    const values = [
        metric.runId,
        metric.sessionId,
        metric.experimentId,
        metric.role,
        metric.provider,
        metric.model,
        metric.startedAt,
        metric.latencyMs,
        metric.status,
        metric.fallbackUsed,
        metric.inputTokens,
        metric.outputTokens,
        metric.totalTokens,
        metric.estimatedCostUsd,
        metric.estimatedCostThb,
        metric.pricingVersion,
        metric.exchangeRateVersion,
        metric.errorCode,
    ];

    await database.query(
        `
        INSERT INTO model_run_metrics (
            run_id, session_id, experiment_id, role, provider, model,
            started_at, latency_ms, status, fallback_used,
            input_tokens, output_tokens, total_tokens,
            estimated_cost_usd, estimated_cost_thb,
            pricing_version, exchange_rate_version, error_code
        )
        SELECT
            $1::uuid, cs.id, $3, $4, $5, $6,
            $7::timestamptz, $8, $9, $10,
            $11, $12, $13, $14, $15, $16, $17, $18
        FROM chat_sessions cs
        WHERE cs.id = $2::uuid
        ON CONFLICT (run_id) DO NOTHING
        `,
        values
    );

    await database.query(
        `
        INSERT INTO public.business_cost_records (
            cost_type, occurred_at, amount, currency, session_id, model_run_id,
            source, evidence_type, metadata
        )
        SELECT
            'model_inference', $4::timestamptz,
            COALESCE($6::numeric, $5::numeric),
            CASE WHEN $6::numeric IS NOT NULL THEN 'THB' ELSE 'USD' END,
            $2::text, $1::uuid, 'model_run_metrics',
            CASE WHEN $3 LIKE 'wp5-%' THEN 'simulated' ELSE 'live' END,
            jsonb_build_object('experimentId', $3)
        WHERE COALESCE($6::numeric, $5::numeric) IS NOT NULL
        ON CONFLICT DO NOTHING
        `,
        [
            metric.runId,
            metric.sessionId,
            metric.experimentId,
            metric.startedAt,
            metric.estimatedCostUsd,
            metric.estimatedCostThb,
        ]
    );
}

async function assertBudgetAvailable(params: {
    config: RecommendationModelConfig;
    experimentId: string | null;
    env: NodeJS.ProcessEnv;
    database: Queryable;
}): Promise<void> {
    if (
        params.config.provider === "ollama" ||
        !params.experimentId
    ) {
        return;
    }
    const hardLimit = Number(params.env.MODEL_RUN_HARD_LIMIT_THB);
    if (!Number.isFinite(hardLimit) || hardLimit <= 0) return;
    if (
        !pricingFor(params.config) ||
        !Number.isFinite(Number(params.env.MODEL_RUN_USD_TO_THB))
    ) {
        throw new ModelRunPricingUnavailableError();
    }

    const result = await params.database.query<{ spent_thb: string }>(
        `
        SELECT COALESCE(SUM(estimated_cost_thb), 0)::text AS spent_thb
        FROM model_run_metrics
        WHERE experiment_id = $1
          AND status = 'success'
        `,
        [params.experimentId]
    );
    const spent = Number(result.rows[0]?.spent_thb ?? "0");
    if (Number.isFinite(spent) && spent >= hardLimit) {
        throw new ModelRunBudgetExceededError();
    }
}

async function checkBudgetWithoutFailingChat(params: {
    config: RecommendationModelConfig;
    experimentId: string | null;
    env: NodeJS.ProcessEnv;
    database: Queryable;
}): Promise<void> {
    try {
        await assertBudgetAvailable(params);
    } catch (error) {
        if (
            error instanceof ModelRunBudgetExceededError ||
            error instanceof ModelRunPricingUnavailableError
        ) {
            throw error;
        }
        console.error("model metric budget check failed");
    }
}

function errorCode(error: unknown): string {
    if (
        error instanceof ModelRunBudgetExceededError ||
        error instanceof ModelRunPricingUnavailableError
    ) {
        return error.code;
    }
    return "model_call_failed";
}

export function instrumentRecommendationChatModel(params: {
    model: RecommendationChatModel;
    config: RecommendationModelConfig;
    dependencies?: InstrumentationDependencies;
}): RecommendationChatModel {
    const dependencies = params.dependencies ?? {};
    const env = dependencies.env ?? process.env;
    if (env.MODEL_RUN_METRICS_ENABLED !== "true") return params.model;

    const context = getModelRunContext();
    if (!context) return params.model;
    const activeContext = context;

    const database = dependencies.database ?? createLazyDatabase();
    const nowMs = dependencies.nowMs ?? Date.now;
    const nowIso =
        dependencies.nowIso ?? (() => new Date().toISOString());
    const createRunId =
        dependencies.createRunId ?? (() => crypto.randomUUID());

    const run = async <T>(
        operation: () => Promise<T>,
        usageFrom: (value: T) => UsageMetadata
    ): Promise<T> => {
        const runId = createRunId();
        const startedAt = nowIso();
        const startedMs = nowMs();
        try {
            await checkBudgetWithoutFailingChat({
                config: params.config,
                experimentId: activeContext.experimentId,
                env,
                database,
            });
            const value = await operation();
            const usage = usageFrom(value);
            const cost = estimateCost({
                config: params.config,
                usage,
                env,
            });
            await insertMetric(
                {
                    runId,
                    sessionId: activeContext.sessionId,
                    experimentId: activeContext.experimentId,
                    role: params.config.role,
                    provider: params.config.provider,
                    model: params.config.model,
                    startedAt,
                    latencyMs: Math.max(0, nowMs() - startedMs),
                    status: "success",
                    fallbackUsed: false,
                    ...usage,
                    ...cost,
                    errorCode: null,
                },
                database
            ).catch((error) =>
                console.error("model metric write failed", error)
            );
            return value;
        } catch (error) {
            const status =
                error instanceof ModelRunBudgetExceededError ||
                error instanceof ModelRunPricingUnavailableError
                    ? "blocked"
                    : "error";
            await insertMetric(
                {
                    runId,
                    sessionId: activeContext.sessionId,
                    experimentId: activeContext.experimentId,
                    role: params.config.role,
                    provider: params.config.provider,
                    model: params.config.model,
                    startedAt,
                    latencyMs: Math.max(0, nowMs() - startedMs),
                    status,
                    fallbackUsed: false,
                    inputTokens: null,
                    outputTokens: null,
                    totalTokens: null,
                    estimatedCostUsd:
                        params.config.provider === "ollama" ? 0 : null,
                    estimatedCostThb:
                        params.config.provider === "ollama" ? 0 : null,
                    pricingVersion:
                        pricingFor(params.config)?.version ?? null,
                    exchangeRateVersion: null,
                    errorCode: errorCode(error),
                },
                database
            ).catch((error) =>
                console.error("model metric write failed", error)
            );
            throw error;
        }
    };

    return {
        invoke: (messages) =>
            run(
                () => params.model.invoke(messages),
                (response) => extractModelUsage(response)
            ),
        async stream(messages) {
            const runId = createRunId();
            const startedAt = nowIso();
            const startedMs = nowMs();
            let source: AsyncIterable<{ content: unknown }>;
            try {
                await checkBudgetWithoutFailingChat({
                    config: params.config,
                    experimentId: activeContext.experimentId,
                    env,
                    database,
                });
                source = await params.model.stream(messages);
            } catch (error) {
                const blocked =
                    error instanceof ModelRunBudgetExceededError ||
                    error instanceof ModelRunPricingUnavailableError;
                await insertMetric(
                    {
                        runId,
                        sessionId: activeContext.sessionId,
                        experimentId: activeContext.experimentId,
                        role: params.config.role,
                        provider: params.config.provider,
                        model: params.config.model,
                        startedAt,
                        latencyMs: Math.max(0, nowMs() - startedMs),
                        status: blocked ? "blocked" : "error",
                        fallbackUsed: false,
                        inputTokens: null,
                        outputTokens: null,
                        totalTokens: null,
                        estimatedCostUsd:
                            params.config.provider === "ollama" ? 0 : null,
                        estimatedCostThb:
                            params.config.provider === "ollama" ? 0 : null,
                        pricingVersion:
                            pricingFor(params.config)?.version ?? null,
                        exchangeRateVersion: null,
                        errorCode: errorCode(error),
                    },
                    database
                ).catch((error) =>
                    console.error("model metric write failed", error)
                );
                throw error;
            }

            async function* measured() {
                let latestUsage: UsageMetadata = {
                    inputTokens: null,
                    outputTokens: null,
                    totalTokens: null,
                };
                try {
                    for await (const chunk of source) {
                        const usage = extractModelUsage(chunk);
                        if (usage.totalTokens !== null) latestUsage = usage;
                        yield chunk;
                    }
                    const cost = estimateCost({
                        config: params.config,
                        usage: latestUsage,
                        env,
                    });
                    await insertMetric(
                        {
                            runId,
                            sessionId: activeContext.sessionId,
                            experimentId: activeContext.experimentId,
                            role: params.config.role,
                            provider: params.config.provider,
                            model: params.config.model,
                            startedAt,
                            latencyMs: Math.max(0, nowMs() - startedMs),
                            status: "success",
                            fallbackUsed: false,
                            ...latestUsage,
                            ...cost,
                            errorCode: null,
                        },
                        database
                    ).catch((error) =>
                        console.error("model metric write failed", error)
                    );
                } catch (error) {
                    await insertMetric(
                        {
                            runId,
                            sessionId: activeContext.sessionId,
                            experimentId: activeContext.experimentId,
                            role: params.config.role,
                            provider: params.config.provider,
                            model: params.config.model,
                            startedAt,
                            latencyMs: Math.max(0, nowMs() - startedMs),
                            status: "error",
                            fallbackUsed: false,
                            inputTokens: null,
                            outputTokens: null,
                            totalTokens: null,
                            estimatedCostUsd:
                                params.config.provider === "ollama" ? 0 : null,
                            estimatedCostThb:
                                params.config.provider === "ollama" ? 0 : null,
                            pricingVersion:
                                pricingFor(params.config)?.version ?? null,
                            exchangeRateVersion: null,
                            errorCode: errorCode(error),
                        },
                        database
                    ).catch((error) =>
                        console.error("model metric write failed", error)
                    );
                    throw error;
                }
            }
            return measured();
        },
    };
}
