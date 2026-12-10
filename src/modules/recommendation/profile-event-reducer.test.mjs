import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import { reduceProfileChangeEvents } from "./profile-event-reducer.ts";

const context = {
    messageId: "message-new",
    now: "2026-07-21T12:00:00.000Z",
    model: "mock-model",
    promptVersion: "test-prompt",
};

const change = (operation, field, value, source = "explicit") => ({
    operation,
    field,
    previousValue: null,
    value,
    source,
    evidenceText: "ข้อความหลักฐาน",
    reason: "ผู้ใช้แก้ความต้องการ",
});

test("adds an array value once and records its evidence", () => {
    const profile = createDefaultRecommendationProfile();
    const updated = reduceProfileChangeEvents(
        profile,
        [
            change("add", "preferredBrands", "Honda"),
            change("add", "preferredBrands", "honda"),
        ],
        context
    );

    assert.deepEqual(updated.preferredBrands, ["honda"]);
    assert.equal(updated.activeCycle.revisions.length, 1);
    assert.equal(updated.activeCycle.revisions[0].evidence.messageId, "message-new");
});

test("updates an array by replacing the old alternatives", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["honda", "toyota"];
    const updated = reduceProfileChangeEvents(
        profile,
        [change("update", "preferredBrands", ["Mazda"])],
        context
    );

    assert.deepEqual(updated.preferredBrands, ["mazda"]);
    assert.deepEqual(updated.activeCycle.revisions[0].previousValue, ["honda", "toyota"]);
});

test("explicit user input replaces the matching Wishlist soft preference", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["toyota"];
    profile.activeCycle.wishlistSoftPreferenceFields = [
        "preferredBrands",
        "preferredBodyTypes",
    ];
    const updated = reduceProfileChangeEvents(
        profile,
        [change("update", "preferredBrands", ["Honda"])],
        context
    );

    assert.deepEqual(updated.preferredBrands, ["honda"]);
    assert.deepEqual(updated.activeCycle.wishlistSoftPreferenceFields, [
        "preferredBodyTypes",
    ]);
});

test("updates one array value without deleting unrelated alternatives", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["honda", "toyota"];
    const event = change("update", "preferredBrands", "Mazda");
    event.previousValue = "Honda";
    const updated = reduceProfileChangeEvents(profile, [event], context);

    assert.deepEqual(updated.preferredBrands, ["toyota", "mazda"]);
});

test("removes only the explicitly named value", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["honda", "toyota"];
    const updated = reduceProfileChangeEvents(
        profile,
        [change("remove", "preferredBrands", "Honda")],
        context
    );

    assert.deepEqual(updated.preferredBrands, ["toyota"]);
});

test("rejects a previous avoid-brand interpretation", () => {
    const profile = createDefaultRecommendationProfile();
    profile.avoidBrands = ["toyota"];
    const updated = reduceProfileChangeEvents(
        profile,
        [change("reject", "avoidBrands", "Toyota")],
        context
    );

    assert.deepEqual(updated.avoidBrands, []);
    assert.equal(updated.activeCycle.revisions[0].status, "rejected");
});

test("updates and normalizes a scalar value", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 500000;
    const updated = reduceProfileChangeEvents(
        profile,
        [change("update", "budgetMax", "600,000")],
        context
    );

    assert.equal(updated.budgetMax, 600000);
    assert.equal(updated.activeCycle.revisions[0].previousValue, 500000);
});

test("does not clear a scalar when the rejected prior value no longer matches", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    const event = change("reject", "budgetMax", 500000);
    event.previousValue = 500000;
    const updated = reduceProfileChangeEvents(profile, [event], context);

    assert.equal(updated.budgetMax, 600000);
    assert.deepEqual(updated.activeCycle.revisions, []);
});

test("removes a scoped concern without changing the cycle", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-1";
    profile.activeCycle.concerns = [
        {
            value: "maintenance cost",
            status: "explicit",
            evidence: [],
            reason: null,
        },
    ];
    const updated = reduceProfileChangeEvents(
        profile,
        [change("remove", "concerns", "maintenance cost")],
        context
    );

    assert.deepEqual(updated.activeCycle.concerns, []);
    assert.equal(updated.activeCycle.cycleId, "cycle-1");
});

test("does not promote an inferred fact into long-term preferences", () => {
    const profile = createDefaultRecommendationProfile();
    const updated = reduceProfileChangeEvents(
        profile,
        [change("add", "confirmedPreferences", "ชอบรถญี่ปุ่น", "inferred")],
        context
    );

    assert.deepEqual(updated.longTermProfile.confirmedPreferences, []);
    assert.deepEqual(updated.activeCycle.revisions, []);
});

test("stores an explicit long-term preference with message evidence", () => {
    const profile = createDefaultRecommendationProfile();
    const updated = reduceProfileChangeEvents(
        profile,
        [change("add", "confirmedPreferences", "ชอบรถญี่ปุ่น")],
        context
    );

    assert.equal(updated.longTermProfile.confirmedPreferences[0].value, "ชอบรถญี่ปุ่น");
    assert.equal(
        updated.longTermProfile.confirmedPreferences[0].evidence[0].messageId,
        "message-new"
    );
});

test("renormalizes remaining weights after a preference is removed", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.rankingMode = "personalized";
    profile.activeCycle.preferences = [
        {
            factor: "price",
            weight: 0.6,
            status: "explicit",
            evidenceMessageIds: ["old"],
            reason: null,
            model: "mock",
            promptVersion: "test",
            calculatedAt: context.now,
        },
        {
            factor: "fuel economy",
            weight: 0.4,
            status: "explicit",
            evidenceMessageIds: ["old"],
            reason: null,
            model: "mock",
            promptVersion: "test",
            calculatedAt: context.now,
        },
    ];
    const updated = reduceProfileChangeEvents(
        profile,
        [change("remove", "preferences", "price")],
        context
    );

    assert.equal(updated.activeCycle.preferences.length, 1);
    assert.equal(updated.activeCycle.preferences[0].weight, 1);
});

test("duplicate and missing removals are deterministic no-ops", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["honda"];
    const updated = reduceProfileChangeEvents(
        profile,
        [
            change("add", "preferredBrands", "Honda"),
            change("remove", "preferredBrands", "Toyota"),
        ],
        context
    );

    assert.deepEqual(updated.preferredBrands, ["honda"]);
    assert.deepEqual(updated.activeCycle.revisions, []);
});
