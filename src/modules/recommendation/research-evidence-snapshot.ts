import type { QueryResultRow } from "pg";
import { BUSINESS_EVIDENCE_QUERY_VERSION } from "./business-dashboard-evidence.ts";

type Queryable = { query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<{ rows: T[] }> };

export async function writeEvidenceSnapshot(database: Queryable, params: {
    snapshotKey: string;
    metricName: string;
    questionId: string;
    from: Date;
    to: Date;
    metricValue: number | null;
    formula: string;
    denominator: string;
    sourceTables: string[];
    evidenceType: string[];
    recordCount: number;
    payload: unknown;
    actorRef?: string;
}): Promise<void> {
    const result = await database.query<{ id: number }>(
        `INSERT INTO public.business_evidence_snapshots
          (snapshot_key, metric_name, question_id, period_start, period_end,
           metric_value, formula, denominator, source_tables, evidence_type,
           record_count, query_version, payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
         ON CONFLICT (snapshot_key) DO UPDATE SET metric_value=EXCLUDED.metric_value,
           record_count=EXCLUDED.record_count, payload=EXCLUDED.payload
         RETURNING id`,
        [params.snapshotKey, params.metricName, params.questionId, params.from.toISOString(), params.to.toISOString(), params.metricValue, params.formula, params.denominator, params.sourceTables, params.evidenceType, params.recordCount, BUSINESS_EVIDENCE_QUERY_VERSION, JSON.stringify(params.payload)],
    );
    await database.query(
        `INSERT INTO public.business_evidence_audit_log
          (snapshot_id, action, actor_type, actor_ref, protocol_version, metadata)
         VALUES ($1, 'created', 'system', $2, $3, $4::jsonb)`,
        [result.rows[0]?.id ?? null, params.actorRef ?? null, BUSINESS_EVIDENCE_QUERY_VERSION, JSON.stringify({ metricName: params.metricName })],
    );
}
