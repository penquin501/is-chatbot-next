import assert from "node:assert/strict";
import test from "node:test";

import { recordBusinessDashboardEvent } from "./business-dashboard-events.ts";

test("records a booking attempt with the canonical event taxonomy", async () => {
    const calls = [];
    const database = {
        async query(text, values) {
            calls.push({ text, values });
            return { rows: [] };
        },
    };

    await recordBusinessDashboardEvent(database, {
        eventKey: "session-1:car-1:booking-attempted:2026-12-07T00:00:00.000Z",
        eventType: "booking_attempted",
        sessionId: "session-1",
        cycleId: "cycle-1",
        searchId: "search-1",
        vehicleId: "car-1",
        occurredAt: "2026-12-07T00:00:00.000Z",
        facts: {
            carId: "car-1",
            title: "Toyota Corolla Altis A",
            price: 499000,
            year: 2021,
            mileageKm: 41000,
            bodyType: "sedan",
            brand: "Toyota",
            model: "Corolla Altis",
            fuel: null,
            transmission: "auto",
            features: [],
            highlights: [],
        },
        saleStatusId: 4,
    });

    assert.equal(calls.length, 1);
    assert.match(calls[0].text, /INSERT INTO public\.business_dashboard_events/);
    assert.equal(calls[0].values[5], "booking_attempted");
    assert.equal(calls[0].values[6], "2026-12-07T00:00:00.000Z");
});
