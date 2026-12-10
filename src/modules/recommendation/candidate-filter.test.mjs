import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    filterCandidate,
    filterCandidates,
    snapshotCandidate,
} from "./candidate-filter.ts";

const car = (overrides = {}) => ({
    carId: "car-1",
    title: "Honda Civic",
    price: 550000,
    year: 2021,
    mileageKm: 65000,
    bodyType: "sedan",
    brand: "Honda",
    model: "Civic",
    fuel: "petrol",
    transmission: "automatic",
    location: "private location",
    dealerId: "private dealer",
    features: ["airbag", "abs"],
    highlights: ["one owner"],
    ...overrides,
});

const mustHave = (factor, expectedValue) => ({
    factor,
    expectedValue,
    status: "explicit",
    evidence: [{ messageId: "m1", text: "ต้องมี" }],
    reason: "user explicitly required it",
});

test("passes every supported explicit constraint", () => {
    const result = filterCandidate(car(), [
        mustHave("transmission", "auto"),
        mustHave("year", 2020),
        mustHave("mileage", 80000),
        mustHave("brand", "honda"),
    ]);

    assert.equal(result.status, "eligible");
    assert.ok(result.decisions.every((decision) => decision.status === "pass"));
});

test("excludes a candidate when one explicit must-have fails", () => {
    const result = filterCandidate(car({ transmission: "manual" }), [
        mustHave("transmission", "auto"),
    ]);

    assert.equal(result.status, "excluded");
    assert.equal(result.decisions[0].status, "fail");
});

test("keeps missing data in needs-verification instead of pass or fail", () => {
    const result = filterCandidate(car({ mileageKm: null }), [
        mustHave("mileage", 80000),
    ]);

    assert.equal(result.status, "needs_verification");
    assert.equal(result.decisions[0].status, "unknown");
});

test("uses unknown for a factor unsupported by deterministic rules", () => {
    const result = filterCandidate(car(), [mustHave("nearby service center", true)]);

    assert.equal(result.status, "needs_verification");
    assert.match(result.decisions[0].reason, /not supported/);
});

test("enforces confirmed profile year and transmission before ranking", () => {
    const profile = createDefaultRecommendationProfile();
    profile.transmission = "auto";
    profile.yearMin = 2022;
    const result = filterCandidates([car({ transmission: "manual", year: 2020 })], profile);

    assert.equal(result.eligible.length, 0);
    assert.equal(result.excluded.length, 1);
});

test("excludes mileage above the profile maximum and keeps zero as unknown", () => {
    const profile = createDefaultRecommendationProfile();
    profile.maxMileage = 40000;
    const result = filterCandidates(
        [
            car({ carId: "over", mileageKm: 118258 }),
            car({ carId: "unknown", mileageKm: 0 }),
            car({ carId: "pass", mileageKm: 26838 }),
        ],
        profile
    );

    assert.deepEqual(
        result.excluded.map((item) => item.vehicleId),
        ["over"]
    );
    assert.deepEqual(
        result.needsVerification.map((item) => item.vehicleId),
        ["unknown"]
    );
    assert.deepEqual(
        result.eligible.map((item) => item.vehicleId),
        ["pass"]
    );
    assert.equal(
        result.needsVerification[0].facts.mileageKm,
        null
    );
});

test("supports alternative brands and body types from the profile", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["toyota", "honda"];
    profile.preferredBodyTypes = ["sedan", "hatchback"];
    const result = filterCandidates(
        [car({ brand: "Toyota", bodyType: "sedan" })],
        profile
    );

    assert.equal(result.eligible.length, 1);
});

test("Wishlist preferences rank candidates without excluding alternatives", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["toyota"];
    profile.preferredBodyTypes = ["mpv-suv"];
    profile.yearMin = 2020;
    profile.transmission = "auto";
    profile.maxMileage = 40000;
    profile.activeCycle.wishlistSoftPreferenceFields = [
        "preferredBrands",
        "preferredBodyTypes",
        "yearMin",
        "transmission",
        "maxMileage",
    ];
    const result = filterCandidates(
        [
            car({
                brand: "Honda",
                bodyType: "sedan",
                year: 2018,
                transmission: "manual",
                mileageKm: 90000,
            }),
        ],
        profile
    );

    assert.equal(result.eligible.length, 1);
    assert.deepEqual(result.eligible[0].decisions, []);
});

test("candidate snapshot excludes location and dealer identifiers", () => {
    const snapshot = snapshotCandidate(car());

    assert.equal("location" in snapshot, false);
    assert.equal("dealerId" in snapshot, false);
    assert.equal(snapshot.carId, "car-1");
});

test("excludes future vehicle years from recommendations", () => {
    const profile = createDefaultRecommendationProfile();
    const result = filterCandidates(
        [car({ year: 2028 })],
        profile,
        { currentYear: 2026 }
    );

    assert.equal(result.excluded.length, 1);
    assert.match(result.excluded[0].decisions.at(-1).reason, /current year/);
});

test("marks robust low price outliers for verification", () => {
    const profile = createDefaultRecommendationProfile();
    const result = filterCandidates(
        [
            car({ carId: "outlier", price: 10000 }),
            car({ carId: "normal-1", price: 450000 }),
            car({ carId: "normal-2", price: 500000 }),
            car({ carId: "normal-3", price: 550000 }),
            car({ carId: "normal-4", price: 600000 }),
        ],
        profile,
        { currentYear: 2026 }
    );

    assert.deepEqual(
        result.needsVerification.map((item) => item.vehicleId),
        ["outlier"]
    );
    assert.match(
        result.needsVerification[0].decisions.at(-1).reason,
        /low outlier/
    );
});
