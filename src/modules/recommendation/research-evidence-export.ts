import type { QueryResultRow } from "pg";
import { researchCaseRegistry } from "./research-evidence-registry.ts";

type Queryable = { query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<{ rows: T[] }> };

export async function buildResearchEvidenceExport(database: Queryable, rcId?: string) {
    const cases = researchCaseRegistry().filter((item) => !rcId || item.id === rcId);
    if (rcId && cases.length === 0) throw new Error("unknown rcId");
    const result = await database.query<{
        rc_id: string; metric_name: string; evidence_type: string; source_table: string;
        source_ref: string; value: unknown; denominator: string | null; limitation: string;
        status: string; protocol_version: string;
    }>(
        `SELECT rc_id, metric_name, evidence_type, source_table, source_ref, value,
                denominator, limitation, status, protocol_version
         FROM public.research_evidence_records
         WHERE ($1::text IS NULL OR rc_id = $1)
         ORDER BY rc_id, metric_name, source_ref`,
        [rcId ?? null],
    );
    return cases.map((item) => {
        const records = result.rows.filter((row) => row.rc_id === item.id);
        const supported = records.some((record) => record.status === "supported");
        return {
            rc: item,
            status: supported ? "supported" : records.length > 0 ? "insufficient" : "not_run",
            records,
            allowedClaim: supported ? item.allowedClaim : "ยังไม่ควร claim จนกว่า evidence จะผ่าน quality gate",
        };
    });
}

export function researchEvidenceCsv(payload: Awaited<ReturnType<typeof buildResearchEvidenceExport>>): string {
    const header = "rcId,question,metric,status,sourceTable,sourceRef,denominator,limitation,allowedClaim";
    const rows = payload.flatMap((item) => {
        const records = item.records.length === 0
            ? [[item.rc.id, item.rc.question, item.rc.metric, item.status, "", "", "", "no evidence record", item.allowedClaim]]
            : item.records.map((record) => [item.rc.id, item.rc.question, record.metric_name, item.status, record.source_table, record.source_ref, record.denominator ?? "", record.limitation, item.allowedClaim]);
        return records.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","));
    });
    return [header, ...rows].join("\n");
}
