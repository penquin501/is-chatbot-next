import type { PoolClient } from "pg";
import type { CandidateFactSnapshot } from "../../schema/recommendation-profile.schema.ts";

type BusinessEventType =
    | "recommendation_presented"
    | "vehicle_interested"
    | "vehicle_uninterested"
    | "booking_attempted"
    | "booking_unavailable"
    | "booking_confirmed"
    | "booking_cancelled";

export async function recordBusinessDashboardEvent(
    client: Pick<PoolClient, "query">,
    params: {
        eventKey: string;
        eventType: BusinessEventType;
        sessionId: string;
        cycleId?: string | null;
        searchId?: string | null;
        vehicleId: string;
        occurredAt: string;
        facts?: CandidateFactSnapshot | null;
        saleStatusId?: number | null;
        metadata?: Record<string, unknown>;
    },
): Promise<void> {
    const facts = params.facts ?? null;

    await client.query(
        `
        INSERT INTO public.business_dashboard_events (
            event_key,
            session_id,
            cycle_id,
            vehicle_id,
            search_id,
            event_type,
            occurred_at,
            listed_price,
            sale_status_id,
            source,
            evidence_type,
            metadata
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'application', 'live', $10::jsonb)
        ON CONFLICT (event_key) DO NOTHING
        `,
        [
            params.eventKey,
            params.sessionId,
            params.cycleId ?? null,
            params.vehicleId,
            params.searchId ?? null,
            params.eventType,
            params.occurredAt,
            facts?.price ?? null,
            params.saleStatusId ?? facts?.saleStatusId ?? null,
            JSON.stringify({
                title: facts?.title ?? null,
                brand: facts?.brand ?? null,
                model: facts?.model ?? null,
                bodyType: facts?.bodyType ?? null,
                ...(params.metadata ?? {}),
            }),
        ],
    );
}
