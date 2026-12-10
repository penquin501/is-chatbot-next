import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "./profile-types.ts";
import {
    analyzeWishlistForProfile,
    classifyWishlistProposalAnswer,
    createWishlistProfileProposal,
    describeWishlistProfileProposal,
    isWishlistPersonalizationRequest,
    resolveWishlistProfileProposal,
} from "./wishlist-personalization.ts";

function item(id, overrides = {}) {
    return {
        vehicleId: id,
        searchId: "search-1",
        selectedAt: "2026-07-28T01:00:00.000Z",
        facts: {
            carId: id,
            title: `CAR ${id}`,
            price: 500000,
            year: 2022,
            mileageKm: 30000,
            bodyType: "sedan",
            brand: "TOYOTA",
            model: null,
            fuel: null,
            transmission: "auto",
            features: [],
            highlights: [],
            ...overrides,
        },
    };
}

function analyze(items, profile = createDefaultRecommendationProfile()) {
    profile.wishlist = items;
    return analyzeWishlistForProfile({
        profile,
        proposalId: "proposal-1",
        now: "2026-07-28T02:00:00.000Z",
    });
}

test("builds a confirmation-only proposal from one selected car", () => {
    const result = analyze([
        item("car-1", {
            price: 619000,
            year: 2022,
            mileageKm: 37000,
            bodyType: "mpv-suv",
        }),
    ]);

    assert.equal(result.proposal?.status, "pending");
    assert.deepEqual(result.proposal?.sourceVehicleIds, ["car-1"]);
    assert.deepEqual(result.proposal?.proposedCriteria.preferredBrands, ["toyota"]);
    assert.deepEqual(result.proposal?.proposedCriteria.preferredBodyTypes, ["mpv-suv"]);
    assert.deepEqual(result.proposal?.observedRanges.price, {
        min: 619000,
        max: 619000,
    });
    assert.equal(result.proposal?.proposedCriteria.budgetMin, null);
    assert.equal(result.proposal?.proposedCriteria.budgetMax, 619000);
    assert.equal(result.proposal?.observedRanges.year, null);
    assert.equal(result.proposal?.observedRanges.mileageKm, null);
    assert.equal(result.proposal?.proposedCriteria.yearMin, null);
    assert.equal(result.proposal?.proposedCriteria.maxMileage, null);
});

test("uses a strict majority and keeps numeric observations as ranges", () => {
    const result = analyze([
        item("car-1", { price: 619000, year: 2022, mileageKm: 37000, bodyType: "mpv-suv" }),
        item("car-2", { price: 498000, year: 2018, mileageKm: null, bodyType: "mpv-suv" }),
        item("car-3", { price: 579000, year: 2020, mileageKm: 45000, bodyType: "sedan" }),
    ]);

    assert.deepEqual(result.proposal?.proposedCriteria.preferredBodyTypes, ["mpv-suv"]);
    assert.deepEqual(result.proposal?.observedRanges.price, {
        min: 498000,
        max: 619000,
    });
    assert.deepEqual(result.proposal?.observedRanges.year, {
        min: 2018,
        max: 2022,
    });
    assert.deepEqual(result.proposal?.observedRanges.mileageKm, {
        min: 37000,
        max: 45000,
    });
});

test("does not infer a categorical field without a strict majority", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["honda"];
    const result = analyze([
        item("car-1", { brand: "TOYOTA", bodyType: "sedan" }),
        item("car-2", { brand: "HONDA", bodyType: "mpv-suv" }),
    ], profile);

    assert.deepEqual(result.proposal?.proposedCriteria.preferredBrands, ["honda"]);
    assert.deepEqual(result.proposal?.proposedCriteria.preferredBodyTypes, []);
    assert.ok(result.unresolvedFields.includes("preferredBrands"));
    assert.ok(result.unresolvedFields.includes("preferredBodyTypes"));
});

test("missing facts cannot manufacture a majority or numeric range", () => {
    const result = analyze([
        item("car-1", {
            price: null,
            year: null,
            mileageKm: null,
            bodyType: null,
            brand: null,
            transmission: null,
        }),
        item("car-2", {
            price: null,
            year: null,
            mileageKm: null,
            bodyType: null,
            brand: null,
            transmission: null,
        }),
    ]);

    assert.equal(result.proposal, null);
    assert.deepEqual(result.unresolvedFields, [
        "preferredBrands",
        "preferredBodyTypes",
        "transmission",
    ]);
});

test("empty wishlist produces no proposal", () => {
    assert.deepEqual(analyze([]), {
        proposal: null,
        unresolvedFields: [],
    });
});

test("recognizes only the explicit returning action and clear answers", () => {
    assert.equal(
        isWishlistPersonalizationRequest("แนะนำจากรถที่เก็บไว้"),
        true
    );
    assert.equal(isWishlistPersonalizationRequest("รถที่เก็บไว้"), false);
    assert.equal(classifyWishlistProposalAnswer("ยืนยัน"), "confirm");
    assert.equal(
        classifyWishlistProposalAnswer("โอเค ลองหาให้หน่อย"),
        "confirm"
    );
    assert.equal(
        classifyWishlistProposalAnswer("ได้เลย ปรับแล้วค้นหาเลย"),
        "confirm"
    );
    assert.equal(classifyWishlistProposalAnswer("ไม่ต้อง"), "reject");
    assert.equal(
        classifyWishlistProposalAnswer("โอเค แต่ยังไม่ปรับ"),
        "reject"
    );
    assert.equal(classifyWishlistProposalAnswer("ขอดูรถสีขาว"), "skip");
});

test("repeated Wishlist action creates a fresh confirmation proposal", () => {
    const profile = createDefaultRecommendationProfile();
    profile.wishlist = [item("car-1")];
    profile.preferredBrands = ["toyota"];
    profile.preferredBodyTypes = ["sedan"];
    profile.transmission = "auto";
    profile.budgetMax = 500000;
    profile.activeCycle.wishlistSoftPreferenceFields = [
        "preferredBrands",
        "preferredBodyTypes",
        "transmission",
    ];

    const proposed = createWishlistProfileProposal({
        profile,
        proposalId: "repeat-proposal",
        now: "2026-07-28T03:00:00.000Z",
    });

    assert.equal(
        proposed.activeCycle.pendingWishlistProposal?.proposalId,
        "repeat-proposal"
    );
    assert.match(
        describeWishlistProfileProposal(proposed) ?? "",
        /ต้องการใช้เงื่อนไขเหล่านี้/
    );
});

test("stores a pending proposal and proposed evidence without changing criteria", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    profile.wishlist = [item("car-1", { price: 619000 })];
    const proposed = createWishlistProfileProposal({
        profile,
        proposalId: "proposal-1",
        now: "2026-07-28T02:00:00.000Z",
    });

    assert.equal(proposed.budgetMax, 600000);
    assert.equal(
        proposed.activeCycle.pendingWishlistProposal?.proposedCriteria.budgetMax,
        619000
    );
    assert.deepEqual(
        proposed.wishlistPersonalizationEvents.map((event) => event.action),
        ["proposed"]
    );
    assert.match(
        describeWishlistProfileProposal(proposed) ?? "",
        /งบไม่เกิน 619,000 บาท/
    );
});

test("confirmation applies the proposal, preserves Wishlist, and records evidence", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    profile.wishlist = [
        item("car-1", { price: 619000, bodyType: "mpv-suv" }),
    ];
    const proposed = createWishlistProfileProposal({
        profile,
        proposalId: "proposal-1",
        now: "2026-07-28T02:00:00.000Z",
    });
    const confirmed = resolveWishlistProfileProposal({
        profile: proposed,
        answer: "confirm",
        messageId: "message-1",
        now: "2026-07-28T02:01:00.000Z",
        createCycleId: () => "cycle-1",
    });

    assert.equal(confirmed.budgetMax, 619000);
    assert.deepEqual(confirmed.preferredBodyTypes, ["mpv-suv"]);
    assert.deepEqual(
        confirmed.activeCycle.wishlistSoftPreferenceFields,
        ["preferredBrands", "preferredBodyTypes", "transmission"]
    );
    assert.equal(confirmed.activeCycle.pendingWishlistProposal, null);
    assert.equal(confirmed.activeCycle.status, "ready");
    assert.equal(confirmed.wishlist.length, 1);
    assert.deepEqual(
        confirmed.wishlistPersonalizationEvents.map((event) => event.action),
        ["proposed", "confirmed"]
    );
});

test("migrates an earlier confirmation and removes unsupported mileage", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 619000;
    profile.maxMileage = 37000;
    profile.wishlist = [
        item("car-1", { price: 619000, mileageKm: 37000 }),
        item("car-2", { price: 498000, mileageKm: null }),
        item("car-3", { price: 579000, mileageKm: null }),
    ];
    profile.wishlistPersonalizationEvents = [
        {
            proposalId: "old-proposal",
            action: "confirmed",
            sourceVehicleIds: ["car-1", "car-2", "car-3"],
            changedFields: ["budgetMax", "maxMileage"],
            occurredAt: "2026-07-28T01:00:00.000Z",
        },
    ];

    const result = analyzeWishlistForProfile({
        profile,
        proposalId: "migration-proposal",
        now: "2026-07-28T03:00:00.000Z",
    });

    assert.equal(result.proposal?.proposedCriteria.maxMileage, null);
    assert.equal(
        result.proposal?.softPreferenceFields.includes("maxMileage"),
        false
    );
    assert.ok(result.proposal?.changedFields.includes("maxMileage"));
});

test("rejection and skip clear the proposal without changing the main profile", () => {
    for (const answer of ["reject", "skip"]) {
        const profile = createDefaultRecommendationProfile();
        profile.budgetMax = 600000;
        profile.wishlist = [item("car-1", { price: 619000 })];
        const proposed = createWishlistProfileProposal({
            profile,
            proposalId: `proposal-${answer}`,
            now: "2026-07-28T02:00:00.000Z",
        });
        const resolved = resolveWishlistProfileProposal({
            profile: proposed,
            answer,
            messageId: "message-1",
            now: "2026-07-28T02:01:00.000Z",
            createCycleId: () => "unused",
        });

        assert.equal(resolved.budgetMax, 600000);
        assert.equal(resolved.activeCycle.pendingWishlistProposal, null);
        assert.equal(resolved.wishlist.length, 1);
        assert.equal(
            resolved.wishlistPersonalizationEvents.at(-1)?.action,
            answer === "reject" ? "rejected" : "skipped"
        );
    }
});
