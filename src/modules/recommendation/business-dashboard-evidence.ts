import type { QueryResultRow } from "pg";

type Queryable = {
    query<T extends QueryResultRow = QueryResultRow>(
        text: string,
        values?: unknown[],
    ): Promise<{ rows: T[] }>;
};

export const BUSINESS_EVIDENCE_QUERY_VERSION = "business-evidence-v1";

export type EvidenceRecord = {
    eventId: number;
    eventType: string;
    vehicleId: string | null;
    sessionId: string | null;
    occurredAt: string;
    listedPrice: number | null;
    saleStatusId: number | null;
    evidenceType: string;
    metadata: unknown;
};

export async function listDashboardEvidence(
    database: Queryable,
    params: { from: Date; to: Date; eventType?: string; vehicleId?: string },
): Promise<EvidenceRecord[]> {
    const result = await database.query<{
        id: number;
        event_type: string;
        vehicle_id: string | null;
        session_id: string | null;
        occurred_at: string | Date;
        listed_price: string | null;
        sale_status_id: number | null;
        evidence_type: string;
        metadata: unknown;
    }>(
        `
        SELECT id, event_type, vehicle_id, session_id, occurred_at,
               listed_price, sale_status_id, evidence_type, metadata
        FROM public.business_dashboard_events
        WHERE occurred_at >= $1 AND occurred_at < $2
          AND ($3::text IS NULL OR event_type = $3)
          AND ($4::text IS NULL OR vehicle_id = $4)
        ORDER BY occurred_at ASC, id ASC
        LIMIT 500
        `,
        [params.from.toISOString(), params.to.toISOString(), params.eventType ?? null, params.vehicleId ?? null],
    );
    return result.rows.map((row) => ({
        eventId: row.id,
        eventType: row.event_type,
        vehicleId: row.vehicle_id,
        sessionId: row.session_id,
        occurredAt: row.occurred_at instanceof Date ? row.occurred_at.toISOString() : row.occurred_at,
        listedPrice: row.listed_price === null ? null : Number(row.listed_price),
        saleStatusId: row.sale_status_id,
        evidenceType: row.evidence_type,
        metadata: row.metadata,
    }));
}

export function evidenceCsv(records: EvidenceRecord[]): string {
    const header = "eventId,eventType,vehicleId,sessionId,occurredAt,listedPrice,saleStatusId,evidenceType";
    const rows = records.map((record) => [
        record.eventId,
        record.eventType,
        record.vehicleId ?? "",
        record.sessionId ?? "",
        record.occurredAt,
        record.listedPrice ?? "",
        record.saleStatusId ?? "",
        record.evidenceType,
    ].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","));
    return [header, ...rows].join("\n");
}
