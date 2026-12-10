import type { Pool } from "pg";
import type { CarSearchSnapshot } from "../../schema/recommendation-profile.schema.ts";
import { recordBusinessDashboardEvent } from "./business-dashboard-events.ts";

export async function recordInventorySnapshot(
    database: Pick<Pool, "query">,
    snapshot: CarSearchSnapshot,
): Promise<void> {
    for (const candidate of snapshot.candidates) {
        const facts = candidate.facts;
        await database.query(
            `
            INSERT INTO public.business_inventory_snapshots (
                vehicle_id, captured_at, sale_status_id, available_for_booking,
                listed_price, brand, model, body_type, source, evidence_type,
                source_record_id, metadata
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
                    'inventory_api', 'live', $9, $10::jsonb)
            `,
            [
                facts.carId,
                snapshot.searchedAt,
                facts.saleStatusId ?? null,
                facts.saleStatusId === null ||
                    facts.saleStatusId === undefined ||
                    facts.saleStatusId <= 3,
                facts.price ?? null,
                facts.brand ?? null,
                facts.model ?? null,
                facts.bodyType ?? null,
                snapshot.searchId,
                JSON.stringify({
                    cycleId: snapshot.cycleId,
                    filteringRuleVersion: snapshot.filteringRuleVersion,
                }),
            ],
        );
    }
}

export async function recordRecommendationPresentedEvents(
    database: Pick<Pool, "query">,
    snapshot: CarSearchSnapshot,
    sessionId: string,
): Promise<void> {
    const ranking = snapshot.rankings[snapshot.rankings.length - 1];
    if (!ranking) return;

    const candidates = new Map(snapshot.candidates.map((candidate) => [candidate.vehicleId, candidate]));
    for (const score of ranking.candidateScores.filter((item) => item.rank !== null)) {
        const candidate = candidates.get(score.vehicleId);
        if (!candidate) continue;
        await recordBusinessDashboardEvent(database, {
            eventKey: `presentation:${snapshot.searchId}:${ranking.rankingRevision}:${score.vehicleId}`,
            eventType: "recommendation_presented",
            sessionId,
            cycleId: snapshot.cycleId,
            searchId: snapshot.searchId,
            vehicleId: candidate.vehicleId,
            occurredAt: snapshot.searchedAt,
            facts: candidate.facts,
            saleStatusId: candidate.facts.saleStatusId,
            metadata: { rank: score.rank, rankingRevision: ranking.rankingRevision },
        });
    }
}
