import type { QueryResultRow } from "pg";
import { evaluateResearchEvidence, researchCaseRegistry, writeResearchEvidenceRecord } from "./research-evidence-registry.ts";

type Queryable = {
    query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<{ rows: T[] }>;
};

export const RESEARCH_EVIDENCE_PROTOCOL_VERSION = "research-evidence-protocol-v1";

export async function collectBusinessEvidence(
    database: Queryable,
    params: { from: Date; to: Date },
): Promise<void> {
    const eventRows = await database.query<{
        count: string;
        priced: string;
        eligible_cycles: string;
        interested: string;
        attempted: string;
        complete_sequences: string;
    }>(
        `SELECT COUNT(*)::text AS count,
                COUNT(*) FILTER (WHERE listed_price IS NOT NULL)::text AS priced,
                COUNT(DISTINCT cycle_id) FILTER (
                    WHERE event_type = 'recommendation_presented'
                      AND (sale_status_id IS NULL OR sale_status_id <= 3)
                      AND metadata ? 'rank'
                )::text AS eligible_cycles,
                COUNT(*) FILTER (WHERE event_type = 'vehicle_interested')::text AS interested,
                COUNT(*) FILTER (WHERE event_type = 'booking_attempted')::text AS attempted,
                (SELECT COUNT(*)::text FROM (
                    SELECT DISTINCT presented.session_id, presented.cycle_id, presented.vehicle_id
                    FROM public.business_dashboard_events presented
                    JOIN public.business_dashboard_events interested
                      ON interested.session_id = presented.session_id
                     AND interested.cycle_id = presented.cycle_id
                     AND interested.vehicle_id = presented.vehicle_id
                     AND interested.event_type = 'vehicle_interested'
                     AND interested.occurred_at > presented.occurred_at
                    JOIN public.business_dashboard_events attempted
                      ON attempted.session_id = interested.session_id
                     AND attempted.cycle_id = interested.cycle_id
                     AND attempted.vehicle_id = interested.vehicle_id
                     AND attempted.event_type = 'booking_attempted'
                     AND attempted.occurred_at > interested.occurred_at
                    WHERE presented.event_type = 'recommendation_presented'
                      AND presented.occurred_at >= $1 AND attempted.occurred_at < $2
                ) complete) AS complete_sequences
         FROM public.business_dashboard_events
         WHERE occurred_at >= $1 AND occurred_at < $2`,
        [params.from.toISOString(), params.to.toISOString()],
    );
    const row = eventRows.rows[0];
    const count = Number(row?.count ?? 0);
    const priced = Number(row?.priced ?? 0);
    const eligibleCycles = Number(row?.eligible_cycles ?? 0);
    const interested = Number(row?.interested ?? 0);
    const attempted = Number(row?.attempted ?? 0);
    const completeSequences = Number(row?.complete_sequences ?? 0);
    const rc10 = researchCaseRegistry().find((item) => item.id === "RC-10");
    if (!rc10) throw new Error("RC-10 registry entry is missing");
    const gate = evaluateResearchEvidence({
        researchCase: rc10,
        recordCount: count,
        hasDenominator: eligibleCycles > 0,
        hasSource: true,
        hasLimitation: true,
    });
    const missingEvidence = [...gate.missingEvidence];
    if (completeSequences === 0) {
        missingEvidence.push("presented/interested/attempted sequence for one vehicle and cycle");
    }
    await writeResearchEvidenceRecord(database, {
        rcId: "RC-10",
        metricName: "business_event_count",
        evidenceType: "live",
        sourceTable: "business_dashboard_events",
        sourceRef: `${params.from.toISOString()}/${params.to.toISOString()}`,
        value: {
            events: count,
            pricedEvents: priced,
            eligibleCycles,
            interestedEvents: interested,
            attemptedEvents: attempted,
            completeSequences,
        },
        denominator: eligibleCycles > 0 ? "eligible recommendation cycles" : null,
        limitation: "Booking intent is not verified sale or revenue; sequence must include presentation, interest and attempt for the same vehicle and cycle",
        status: missingEvidence.length === 0 ? "supported" : "insufficient",
        protocolVersion: RESEARCH_EVIDENCE_PROTOCOL_VERSION,
    });
}

export async function collectModelEvidence(
    database: Queryable,
    params: { from: Date; to: Date },
): Promise<void> {
    const [result, readiness] = await Promise.all([
        database.query<{
            provider: string;
            model: string;
            role: string;
            runs: string;
            successful_runs: string;
            successful_cost_runs: string;
            missing_success_cost_runs: string;
            avg_latency: string | null;
            cost: string | null;
        }>(
        `SELECT provider, model, role, COUNT(*)::text AS runs,
                COUNT(*) FILTER (WHERE status = 'success')::text AS successful_runs,
                COUNT(*) FILTER (
                    WHERE status = 'success' AND estimated_cost_thb IS NOT NULL
                )::text AS successful_cost_runs,
                COUNT(*) FILTER (
                    WHERE status = 'success' AND estimated_cost_thb IS NULL
                )::text AS missing_success_cost_runs,
                AVG(latency_ms)::text AS avg_latency,
                SUM(estimated_cost_thb)::text AS cost
         FROM public.model_run_metrics
         WHERE started_at >= $1 AND started_at < $2
         GROUP BY provider, model, role`,
        [params.from.toISOString(), params.to.toISOString()],
        ),
        database.query<{
            baseline_runs: string;
            quality_score_records: string;
        }>(
            `SELECT
                (SELECT COUNT(*)::text
                 FROM public.model_run_metrics
                 WHERE provider = 'openai'
                   AND model = 'gpt-5.6-luna'
                   AND status = 'success'
                   AND started_at >= $1 AND started_at < $2) AS baseline_runs,
                (SELECT COUNT(*)::text
                 FROM public.research_evidence_records
                 WHERE rc_id = 'RC-11'
                   AND metric_name = 'role_quality_gate'
                   AND status = 'supported'
                   AND created_at >= $1 AND created_at < $2) AS quality_score_records`,
            [params.from.toISOString(), params.to.toISOString()],
        ),
    ]);
    const rc11 = researchCaseRegistry().find((item) => item.id === "RC-11");
    if (!rc11) throw new Error("RC-11 registry entry is missing");
    const baselineRuns = Number(readiness.rows[0]?.baseline_runs ?? 0);
    const qualityScoreRecords = Number(readiness.rows[0]?.quality_score_records ?? 0);
    for (const row of result.rows) {
        const recordCount = Number(row.runs);
        const successfulRuns = Number(row.successful_runs);
        const missingSuccessfulCostRuns = Number(row.missing_success_cost_runs);
        const gate = evaluateResearchEvidence({
            researchCase: rc11,
            recordCount,
            hasDenominator: recordCount > 0,
            hasSource: true,
            hasLimitation: true,
            hasBaseline: baselineRuns > 0,
        });
        const missingEvidence = [...gate.missingEvidence];
        if (successfulRuns > 0 && missingSuccessfulCostRuns > 0) {
            missingEvidence.push("complete cost metrics for successful runs");
        }
        if (qualityScoreRecords === 0) {
            missingEvidence.push("role quality score evidence");
        }
        await writeResearchEvidenceRecord(database, {
            rcId: "RC-11",
            metricName: "role_quality_cost_latency",
            evidenceType: "live",
            sourceTable: "model_run_metrics",
            sourceRef: `${row.provider}:${row.model}:${row.role}:${params.from.toISOString()}/${params.to.toISOString()}`,
            value: {
                provider: row.provider,
                model: row.model,
                role: row.role,
                runs: recordCount,
                successfulRuns,
                successfulCostRuns: Number(row.successful_cost_runs),
                missingSuccessfulCostRuns,
                averageLatencyMs: row.avg_latency ? Number(row.avg_latency) : null,
                costThb: row.cost ? Number(row.cost) : null,
                baselineRuns,
                qualityScoreRecords,
            },
            denominator: recordCount > 0 ? "model runs" : null,
            limitation: "ต้องมี baseline, cost ของ successful run และ quality score ต่อ model-role ก่อนใช้เลือก model เป็นข้อสรุป",
            status: missingEvidence.length === 0 ? "supported" : "insufficient",
            protocolVersion: RESEARCH_EVIDENCE_PROTOCOL_VERSION,
        });
    }
}

export async function aggregateDemandByModel(
    database: Queryable,
    params: { from: Date; to: Date },
) {
    const result = await database.query<{ brand: string | null; model: string | null; interest_count: string; unique_vehicles: string; average_price: string | null }>(
        `SELECT metadata->>'brand' AS brand, metadata->>'model' AS model,
                COUNT(*) FILTER (WHERE event_type = 'vehicle_interested')::text AS interest_count,
                COUNT(DISTINCT vehicle_id)::text AS unique_vehicles,
                AVG(listed_price)::text AS average_price
         FROM public.business_dashboard_events
         WHERE occurred_at >= $1 AND occurred_at < $2
         GROUP BY metadata->>'brand', metadata->>'model'
         ORDER BY COUNT(*) FILTER (WHERE event_type = 'vehicle_interested') DESC`,
        [params.from.toISOString(), params.to.toISOString()],
    );
    return result.rows.map((row) => ({
        brand: row.brand,
        model: row.model,
        interestCount: Number(row.interest_count),
        uniqueVehicles: Number(row.unique_vehicles),
        averagePrice: row.average_price === null ? null : Number(row.average_price),
    }));
}
