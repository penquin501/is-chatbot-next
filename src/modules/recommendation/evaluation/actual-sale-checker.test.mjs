import assert from "node:assert/strict";
import test from "node:test";

import {
    checkActualSaleStatus,
    validateSaleChronology,
} from "./actual-sale-checker.ts";

test("deduplicates batch ids and preserves not-found results", async () => {
    let requestBody;
    const result = await checkActualSaleStatus({
        carIds: ["car-1", "car-1", "missing"],
        baseUrl: "http://sale.test",
        async fetchImpl(_url, init) {
            requestBody = JSON.parse(init.body);
            return new Response(JSON.stringify({
                results: [
                    { carId: "car-1", found: true, sold: false },
                    { carId: "missing", found: false, sold: false },
                ],
            }), { status: 200 });
        },
    });
    assert.deepEqual(requestBody, { carIds: ["car-1", "missing"] });
    assert.equal(result.results[1].found, false);
});

test("rejects impossible sold-but-not-found responses", async () => {
    await assert.rejects(
        checkActualSaleStatus({
            carIds: ["car-1"],
            baseUrl: "http://sale.test",
            async fetchImpl() {
                return new Response(JSON.stringify({
                    results: [{ carId: "car-1", found: false, sold: true }],
                }), { status: 200 });
            },
        })
    );
});

test("checks sale chronology without inventing a sold time", () => {
    assert.equal(
        validateSaleChronology({
            result: { carId: "car-1", found: true, sold: true },
            evidenceAt: "2026-07-30T10:00:00.000Z",
        }),
        "sold_time_unverified"
    );
    assert.equal(
        validateSaleChronology({
            result: {
                carId: "car-1",
                found: true,
                sold: true,
                soldAt: "2026-07-30T11:00:00.000Z",
            },
            evidenceAt: "2026-07-30T10:00:00.000Z",
        }),
        "eligible"
    );
});
