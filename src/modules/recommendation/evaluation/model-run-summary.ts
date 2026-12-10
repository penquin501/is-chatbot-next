import type { QueryResultRow } from "pg";

export type ModelRunSummaryRow = {
    role: string;
    provider: string;
    model: string;
    status: string;
    run_count: string;
    average_latency_ms: string | null;
    p95_latency_ms: string | null;
    input_tokens: string;
    output_tokens: string;
    estimated_cost_usd: string;
    estimated_cost_thb: string;
};

type Queryable = {
    query<T extends QueryResultRow = QueryResultRow>(
        text: string,
        values?: unknown[]
    ): Promise<{ rows: T[] }>;
};

export type ModelRunSummary = {
    schemaVersion: "model-run-summary-v1";
    experimentId: string;
    generatedAt: string;
    totals: {
        runs: number;
        inputTokens: number;
        outputTokens: number;
        estimatedCostUsd: number;
        estimatedCostThb: number;
    };
    groups: Array<{
        role: string;
        provider: string;
        model: string;
        status: string;
        runs: number;
        averageLatencyMs: number | null;
        p95LatencyMs: number | null;
        inputTokens: number;
        outputTokens: number;
        estimatedCostUsd: number;
        estimatedCostThb: number;
    }>;
};

function number(value: string | null): number {
    const parsed = Number(value ?? "0");
    return Number.isFinite(parsed) ? parsed : 0;
}

export function buildModelRunSummary(params: {
    experimentId: string;
    generatedAt: string;
    rows: ModelRunSummaryRow[];
}): ModelRunSummary {
    const groups = params.rows.map((row) => ({
        role: row.role,
        provider: row.provider,
        model: row.model,
        status: row.status,
        runs: number(row.run_count),
        averageLatencyMs:
            row.average_latency_ms === null
                ? null
                : number(row.average_latency_ms),
        p95LatencyMs:
            row.p95_latency_ms === null ? null : number(row.p95_latency_ms),
        inputTokens: number(row.input_tokens),
        outputTokens: number(row.output_tokens),
        estimatedCostUsd: number(row.estimated_cost_usd),
        estimatedCostThb: number(row.estimated_cost_thb),
    }));

    return {
        schemaVersion: "model-run-summary-v1",
        experimentId: params.experimentId,
        generatedAt: params.generatedAt,
        totals: groups.reduce(
            (totals, group) => ({
                runs: totals.runs + group.runs,
                inputTokens: totals.inputTokens + group.inputTokens,
                outputTokens: totals.outputTokens + group.outputTokens,
                estimatedCostUsd:
                    totals.estimatedCostUsd + group.estimatedCostUsd,
                estimatedCostThb:
                    totals.estimatedCostThb + group.estimatedCostThb,
            }),
            {
                runs: 0,
                inputTokens: 0,
                outputTokens: 0,
                estimatedCostUsd: 0,
                estimatedCostThb: 0,
            }
        ),
        groups,
    };
}

export async function loadModelRunSummary(params: {
    database: Queryable;
    experimentId: string;
    generatedAt?: string;
}): Promise<ModelRunSummary> {
    const result = await params.database.query<ModelRunSummaryRow>(
        `
        SELECT
            role,
            provider,
            model,
            status,
            COUNT(*)::text AS run_count,
            ROUND(AVG(latency_ms), 2)::text AS average_latency_ms,
            ROUND(
                PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms)
            )::text AS p95_latency_ms,
            COALESCE(SUM(input_tokens), 0)::text AS input_tokens,
            COALESCE(SUM(output_tokens), 0)::text AS output_tokens,
            COALESCE(SUM(estimated_cost_usd), 0)::text
                AS estimated_cost_usd,
            COALESCE(SUM(estimated_cost_thb), 0)::text
                AS estimated_cost_thb
        FROM model_run_metrics
        WHERE experiment_id = $1
        GROUP BY role, provider, model, status
        ORDER BY role, provider, model, status
        `,
        [params.experimentId]
    );

    return buildModelRunSummary({
        experimentId: params.experimentId,
        generatedAt: params.generatedAt ?? new Date().toISOString(),
        rows: result.rows,
    });
}
