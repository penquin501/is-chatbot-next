import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    setWishlistSelection,
    WishlistVehicleNotPresentedError,
} from "./session-wishlist.ts";

function profile() {
    const value = createDefaultRecommendationProfile();
    value.activeCycle.searchSnapshots = [{
        searchId: "search-1",
        cycleId: "cycle-1",
        searchedAt: "2026-07-28T00:00:00.000Z",
        filteringRuleVersion: "test",
        requestBody: {},
        rawCandidateCount: 1,
        candidates: [{
            vehicleId: "car-1",
            status: "eligible",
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
            decisions: [],
        }],
        rankings: [],
    }];
    return value;
}

test("selects a presented car once and keeps an evidence event", () => {
    const selected = setWishlistSelection({
        profile: profile(),
        vehicleId: "car-1",
        selected: true,
        now: "2026-07-28T01:00:00.000Z",
    });
    const repeated = setWishlistSelection({
        profile: selected,
        vehicleId: "car-1",
        selected: true,
        now: "2026-07-28T01:01:00.000Z",
    });
    assert.equal(repeated.wishlist.length, 1);
    assert.equal(repeated.interestEvents.length, 1);
    assert.equal(repeated.wishlist[0].facts.title, "TOYOTA VELOZ");
});

test("removes the active item without deleting selection evidence", () => {
    const selected = setWishlistSelection({
        profile: profile(),
        vehicleId: "car-1",
        selected: true,
        now: "2026-07-28T01:00:00.000Z",
    });
    const removed = setWishlistSelection({
        profile: selected,
        vehicleId: "car-1",
        selected: false,
        now: "2026-07-28T01:02:00.000Z",
    });
    assert.equal(removed.wishlist.length, 0);
    assert.deepEqual(
        removed.interestEvents.map((event) => event.action),
        ["selected", "removed"]
    );
});

test("rejects a vehicle that was never presented in the session", () => {
    assert.throws(
        () => setWishlistSelection({
            profile: profile(),
            vehicleId: "other-car",
            selected: true,
            now: "2026-07-28T01:00:00.000Z",
        }),
        WishlistVehicleNotPresentedError
    );
});
