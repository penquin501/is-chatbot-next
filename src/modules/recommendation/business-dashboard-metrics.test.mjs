import assert from "node:assert/strict";
import test from "node:test";

import { getBusinessDashboardMetrics } from "./business-dashboard-metrics.ts";

test("deduplicates booking intent and potential value by session, vehicle and cycle", async () => {
    const queries = [];
    const pool = {
        async query(text) {
            queries.push(text);
            if (text.includes("GROUP BY event_type, evidence_type")) {
                return {
                    rows: [
                        { event_type: "vehicle_interested", evidence_type: "live", event_count: "2", vehicle_count: "1", average_price: "500000" },
                    ],
                };
            }
            if (text.includes("total_booking_intent")) {
                return {
                    rows: [{ unavailable_interest: "0", total_booking_intent: "1", booking_intent_sessions: "1", booking_intent_vehicles: "1", eligible_presented_sessions: "0", eligible_presented_vehicles: "0", potential_booking_value: "500000", verified_sale_value: null, recorded_cost: null }],
                };
            }
            return { rows: [{ snapshots: "0", available: "0", unavailable: "0" }] };
        },
    };

    const metrics = await getBusinessDashboardMetrics(pool, {
        from: new Date("2026-01-01T00:00:00.000Z"),
        to: new Date("2026-02-01T00:00:00.000Z"),
    });

    assert.equal(metrics.funnel.confirmedBookings, 1);
    assert.equal(metrics.opportunity.potentialBookingValue, 500000);
    assert.equal(metrics.rates.customerBookingIntentRate, null);
    assert.equal(metrics.rates.eligibleVehicleBookingRate, null);
    assert.match(queries[1], /DISTINCT ON \(session_id, vehicle_id, cycle_id\)/);
});
