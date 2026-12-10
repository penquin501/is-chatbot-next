import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import { mergeConcurrentBookingState } from "./profile-concurrency.ts";

function bookedProfile() {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.status = "completed";
    profile.activeCycle.updatedAt = "2026-12-07T00:00:02.000Z";
    profile.bookings.push({
        vehicleId: "car-1",
        searchId: "search-1",
        cycleId: "cycle-1",
        facts: {
            carId: "car-1",
            saleStatusId: 4,
            saleStatusName: "booked",
            title: "Toyota Yaris",
            price: 399000,
            year: 2022,
            mileageKm: 18000,
            bodyType: "sedan",
            brand: "TOYOTA",
            model: "YARIS",
            fuel: "เบนซิน",
            transmission: "auto",
            features: [],
            highlights: [],
        },
        previousSaleStatusId: 1,
        status: "booked",
        bookedAt: "2026-12-07T00:00:02.000Z",
        cancelledAt: null,
    });
    profile.bookingEvents.push({
        vehicleId: "car-1",
        searchId: "search-1",
        cycleId: "cycle-1",
        action: "booked",
        occurredAt: "2026-12-07T00:00:02.000Z",
    });
    return profile;
}

test("stale chat profile cannot erase a newer booking", () => {
    const stale = createDefaultRecommendationProfile();
    stale.budgetMax = 500000;

    const merged = mergeConcurrentBookingState(stale, bookedProfile());

    assert.equal(merged.budgetMax, 500000);
    assert.equal(merged.bookings[0].vehicleId, "car-1");
    assert.equal(merged.bookingEvents[0].action, "booked");
    assert.equal(merged.activeCycle.status, "completed");
});

test("a profile that already contains the latest booking is unchanged", () => {
    const current = bookedProfile();
    const merged = mergeConcurrentBookingState(current, current);

    assert.deepEqual(merged.bookings, current.bookings);
    assert.deepEqual(merged.bookingEvents, current.bookingEvents);
});
