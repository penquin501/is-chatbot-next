import type { QueryResultRow } from "pg";
import type { ActualSaleResult } from "./evaluation/actual-sale-checker.ts";

type Queryable = {
    query<T extends QueryResultRow = QueryResultRow>(
        text: string,
        values?: unknown[],
    ): Promise<{ rows: T[] }>;
};

export async function recordSaleOutcome(
    database: Queryable,
    params: {
        result: ActualSaleResult;
        checkedAt: string;
        evidenceType?: "live" | "historical" | "simulated" | "estimated" | "verified";
    },
): Promise<void> {
    const outcomeType = params.result.sold ? "vehicle_sold" : "vehicle_not_sold";
    await database.query(
        `
        INSERT INTO public.business_sale_outcomes (
            vehicle_id, outcome_type, outcome_at, sale_price, source,
            evidence_type, evidence_ref, notes
        )
        VALUES ($1, $2, $3, $4, 'inventory_api', $5, $6, $7)
        `,
        [
            params.result.carId,
            outcomeType,
            params.result.soldAt ?? null,
            params.result.soldPrice ?? null,
            params.evidenceType ?? "verified",
            `actual-sale-check:${params.checkedAt}`,
            params.result.found ? null : "vehicle was not found by the sale-status API",
        ],
    );
}
