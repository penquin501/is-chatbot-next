import assert from "node:assert/strict";
import test from "node:test";

import {
    adaptRecommendationProfile,
    createDefaultRecommendationProfile,
} from "./recommendation-profile.schema.ts";

test("creates independent nested defaults", () => {
    const first = createDefaultRecommendationProfile();
    const second = createDefaultRecommendationProfile();

    first.longTermProfile.usagePatterns.push({
        value: "daily_commute",
        status: "explicit",
        evidence: [],
        reason: null,
    });
    first.activeCycle.questionState.budget = "skipped";

    assert.equal(second.longTermProfile.usagePatterns.length, 0);
    assert.deepEqual(second.activeCycle.questionState, {});
    assert.equal(second.activeCycle.rankingMode, "comparison_only");
});

test("adapts the legacy flat profile without losing criteria", () => {
    const adapted = adaptRecommendationProfile({
        budgetMin: 300000,
        budgetMax: 500000,
        preferredBrands: ["honda"],
        avoidBrands: ["ford"],
        preferredBodyTypes: ["sedan"],
        yearMin: 2020,
        yearMax: 2024,
        transmission: "auto",
        maxMileage: 80000,
    });

    assert.equal(adapted.budgetMin, 300000);
    assert.equal(adapted.budgetMax, 500000);
    assert.deepEqual(adapted.preferredBrands, ["honda"]);
    assert.equal(adapted.transmission, "auto");
    assert.equal(adapted.activeCycle.status, "idle");
    assert.equal(adapted.longTermProfile.confirmedPreferences.length, 0);
});

test("preserves final profile scopes when adapting persisted JSON", () => {
    const source = createDefaultRecommendationProfile();
    source.activeCycle.cycleId = "cycle-001";
    source.activeCycle.status = "collecting";
    source.activeCycle.budget.target = 500000;
    source.activeCycle.budget.status = "explicit";
    source.activeCycle.questionState.priority = "answered";
    source.longTermProfile.communicationPreferences.preferredStyle = "concise";
    source.bookings.push({
        vehicleId: "car-1",
        searchId: "search-1",
        cycleId: "cycle-001",
        facts: {
            carId: "car-1",
            title: "TOYOTA VELOZ",
            price: 619000,
            year: 2022,
            mileageKm: 37000,
            bodyType: "mpv-suv",
            brand: "TOYOTA",
            model: "VELOZ",
            fuel: null,
            transmission: "auto",
            features: [],
            highlights: [],
        },
        status: "booked",
        bookedAt: "2026-07-28T01:00:00.000Z",
        cancelledAt: null,
    });

    const adapted = adaptRecommendationProfile(source);

    assert.equal(adapted.activeCycle.cycleId, "cycle-001");
    assert.equal(adapted.activeCycle.budget.target, 500000);
    assert.equal(adapted.activeCycle.questionState.priority, "answered");
    assert.equal(
        adapted.longTermProfile.communicationPreferences.preferredStyle,
        "concise"
    );
    assert.equal(adapted.bookings[0].vehicleId, "car-1");
});

test("falls back safely for invalid persisted values", () => {
    const adapted = adaptRecommendationProfile({
        budgetMax: "not-a-number",
        preferredBrands: ["toyota", 123],
        transmission: "cvt",
        activeCycle: { budget: { maximum: "unknown" } },
    });

    assert.equal(adapted.budgetMax, null);
    assert.deepEqual(adapted.preferredBrands, ["toyota"]);
    assert.equal(adapted.transmission, null);
    assert.equal(adapted.activeCycle.budget.maximum, null);
});
