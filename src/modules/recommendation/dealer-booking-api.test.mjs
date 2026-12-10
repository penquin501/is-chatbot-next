import assert from "node:assert/strict";
import test from "node:test";

import { updateDealerCarStatus } from "./dealer-booking-api.ts";

test("sends Booking status 4 and preserves a known previous status", async () => {
    let request;
    await updateDealerCarStatus({
        baseUrl: "https://cars.example",
        carId: "car-1",
        saleStatusId: 4,
        previousSaleStatusId: 2,
        fetchImpl: async (url, init) => {
            request = { url, init };
            return new Response("{}", { status: 200 });
        },
    });
    assert.equal(request.url, "https://cars.example/api/public/dealer-customers/4");
    assert.deepEqual(JSON.parse(request.init.body), {
        carId: "car-1",
        previousSaleStatusId: 2,
    });
});

test("omits previous status for a null-status Booking", async () => {
    let body;
    await updateDealerCarStatus({
        baseUrl: "https://cars.example",
        carId: "car-null",
        saleStatusId: 4,
        fetchImpl: async (_url, init) => {
            body = JSON.parse(init.body);
            return new Response("{}", { status: 200 });
        },
    });
    assert.deepEqual(body, { carId: "car-null" });
});

test("does not hide a Nest.js error", async () => {
    await assert.rejects(
        () =>
            updateDealerCarStatus({
                baseUrl: "https://cars.example",
                carId: "car-1",
                saleStatusId: 1,
                fetchImpl: async () => new Response("{}", { status: 409 }),
            }),
        /responded 409/
    );
});
