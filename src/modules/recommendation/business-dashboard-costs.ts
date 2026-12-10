import type { QueryResultRow } from "pg";

type Queryable = {
    query<T extends QueryResultRow = QueryResultRow>(
        text: string,
        values?: unknown[],
    ): Promise<{ rows: T[] }>;
};

export async function recordModelRunCost(
    database: Queryable,
    params: {
        runId: string;
        sessionId: string;
        occurredAt: string;
        amount: number | null;
        currency: "USD" | "THB";
        experimentId: string | null;
    },
): Promise<void> {
    if (params.amount === null || !Number.isFinite(params.amount) || params.amount < 0) {
        return;
    }

    const evidenceType = params.experimentId?.startsWith("wp5-")
        ? "simulated"
        : "live";

    await database.query(
        `
        INSERT INTO public.business_cost_records (
            cost_type, occurred_at, amount, currency, session_id, model_run_id,
            source, evidence_type, metadata
        )
        VALUES ('model_inference', $1, $2, $3, $4::text, $5::uuid,
                'model_run_metrics', $6, $7::jsonb)
        ON CONFLICT DO NOTHING
        `,
        [
            params.occurredAt,
            params.amount,
            params.currency,
            params.sessionId,
            params.runId,
            evidenceType,
            JSON.stringify({ experimentId: params.experimentId }),
        ],
    );
}
