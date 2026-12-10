import { normalizeCarApiUrl, resolveCarApiUrl } from "./car-api-config.ts";

export class DealerBookingApiError extends Error {
    public readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
        this.name = "DealerBookingApiError";
    }
}

export type DealerCarSaleStatusId = 1 | 2 | 3 | 4;

export async function updateDealerCarStatus(params: {
    carId: string;
    saleStatusId: DealerCarSaleStatusId;
    previousSaleStatusId?: 1 | 2 | 3;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
}): Promise<void> {
    const baseUrl = params.baseUrl
        ? normalizeCarApiUrl(params.baseUrl)
        : resolveCarApiUrl();
    const body: Record<string, unknown> = { carId: params.carId };
    if (params.previousSaleStatusId !== undefined) {
        body.previousSaleStatusId = params.previousSaleStatusId;
    }
    const response = await (params.fetchImpl ?? fetch)(
        `${baseUrl}/api/public/dealer-customers/${params.saleStatusId}`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            cache: "no-store",
        }
    );
    if (!response.ok) {
        throw new DealerBookingApiError(
            response.status,
            `dealer booking api responded ${response.status}`
        );
    }
}
