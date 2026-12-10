import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "./profile-types.ts";
import { mergeProfile } from "./profile-merge.ts";

function carFacts() {
    return {
        carId: "car-1",
        title: "TOYOTA VELOZ",
        price: 619000,
        year: 2022,
        mileageKm: 37000,
        bodyType: "mpv-suv",
        brand: "toyota",
        model: "veloz",
        fuel: null,
        transmission: "auto",
        features: [],
        highlights: [],
    };
}

test("legacy criteria updates preserve every canonical profile scope", () => {
    const current = createDefaultRecommendationProfile();
    current.budgetMax = 600000;
    current.preferredBodyTypes = ["sedan"];
    current.wishlist = [
        {
            vehicleId: "car-1",
            searchId: "search-1",
            facts: carFacts(),
            selectedAt: "2026-07-28T07:00:00.000Z",
        },
    ];
    current.interestEvents = [
        {
            vehicleId: "car-1",
            searchId: "search-1",
            action: "selected",
            occurredAt: "2026-07-28T07:00:00.000Z",
        },
    ];
    current.bookings = [
        {
            vehicleId: "car-1",
            searchId: "search-1",
            cycleId: "cycle-1",
            facts: carFacts(),
            status: "booked",
            bookedAt: "2026-07-28T07:05:00.000Z",
            cancelledAt: null,
        },
    ];
    current.bookingEvents = [
        {
            vehicleId: "car-1",
            searchId: "search-1",
            cycleId: "cycle-1",
            action: "booked",
            occurredAt: "2026-07-28T07:05:00.000Z",
        },
    ];
    current.activeCycle.temporaryScenario = {
        scenarioId: "scenario-1",
        status: "active",
        baseCriteria: {
            budgetMin: null,
            budgetMax: 600000,
            preferredBrands: ["toyota"],
            avoidBrands: [],
            preferredBodyTypes: ["sedan"],
            yearMin: 2010,
            yearMax: null,
            transmission: "auto",
            maxMileage: 40000,
        },
        criteria: {
            budgetMin: null,
            budgetMax: 700000,
            preferredBrands: ["toyota"],
            avoidBrands: [],
            preferredBodyTypes: ["mpv-suv"],
            yearMin: 2010,
            yearMax: null,
            transmission: "auto",
            maxMileage: 40000,
        },
        changedFields: ["budgetMax", "preferredBodyTypes"],
        sourceMessageIds: ["message-1"],
        createdAt: "2026-07-28T07:00:00.000Z",
        updatedAt: "2026-07-28T07:00:00.000Z",
    };

    const incoming = createDefaultRecommendationProfile();
    incoming.maxMileage = 35000;
    const merged = mergeProfile(current, incoming);

    assert.equal(merged.maxMileage, 35000);
    assert.deepEqual(merged.wishlist, current.wishlist);
    assert.deepEqual(merged.interestEvents, current.interestEvents);
    assert.deepEqual(merged.bookings, current.bookings);
    assert.deepEqual(merged.bookingEvents, current.bookingEvents);
    assert.deepEqual(
        merged.activeCycle?.temporaryScenario,
        current.activeCycle.temporaryScenario
    );
    assert.deepEqual(merged.longTermProfile, current.longTermProfile);
    assert.deepEqual(merged.cycleHistory, current.cycleHistory);
});
