import { z } from "zod";
import type { QueryResultRow } from "pg";
import { recordSaleOutcome } from "../business-dashboard-sales.ts";

type Queryable = {
    query<T extends QueryResultRow = QueryResultRow>(
        text: string,
        values?: unknown[],
    ): Promise<{ rows: T[] }>;
};

export const ACTUAL_SALE_CHECK_VERSION = "wp5-actual-sale-check-v1";

const saleResultSchema = z
    .object({
        carId: z.string().min(1),
        found: z.boolean(),
        sold: z.boolean(),
        soldAt: z.string().datetime().optional(),
        soldPrice: z.number().positive().optional(),
    })
    .passthrough()
    .superRefine((value, context) => {
        if (value.sold && !value.found) {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                message: "sold result must also be found",
            });
        }
    });

export const actualSaleResponseSchema = z
    .object({
        results: z.array(saleResultSchema),
    })
    .strict();

export type ActualSaleResult = z.infer<typeof saleResultSchema>;

export async function checkActualSaleStatus(params: {
    carIds: string[];
    baseUrl?: string;
    fetchImpl?: typeof fetch;
    database?: Queryable;
}) {
    const carIds = [...new Set(params.carIds.map((id) => id.trim()))].filter(
        Boolean
    );
    if (carIds.length === 0) throw new Error("carIds are required");
    if (carIds.length > 100) throw new Error("at most 100 carIds are allowed");
    const baseUrl = (params.baseUrl ?? process.env.CAR_API_URL ??
        "http://localhost:3002").replace(/\/+$/, "");
    const httpResponse = await (params.fetchImpl ?? fetch)(
        `${baseUrl}/api/public/dealer-customers/search`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ carIds }),
            cache: "no-store",
        }
    );
    if (!httpResponse.ok) {
        throw new Error(`sale api responded ${httpResponse.status}`);
    }
    const parsed = actualSaleResponseSchema.parse(await httpResponse.json());
    const byId = new Map(parsed.results.map((item) => [item.carId, item]));
    const checkedResult = {
        schemaVersion: ACTUAL_SALE_CHECK_VERSION,
        checkedAt: new Date().toISOString(),
        requestedCarIds: carIds,
        results: carIds.map(
            (carId) =>
                byId.get(carId) ?? {
                    carId,
                    found: false,
                    sold: false,
                    responseMissing: true,
                }
        ),
    };
    if (params.database) {
        for (const result of checkedResult.results) {
            await recordSaleOutcome(params.database, {
                result,
                checkedAt: checkedResult.checkedAt,
            });
        }
    }
    return checkedResult;
}

export function validateSaleChronology(params: {
    result: ActualSaleResult;
    evidenceAt: string | null;
}) {
    if (!params.result.sold) return "not_sold" as const;
    if (!params.result.soldAt) return "sold_time_unverified" as const;
    if (!params.evidenceAt) return "unmatched" as const;
    return Date.parse(params.result.soldAt) > Date.parse(params.evidenceAt)
        ? "eligible" as const
        : "chronology_failure" as const;
}
