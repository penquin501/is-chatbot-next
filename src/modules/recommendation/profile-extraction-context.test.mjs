import assert from "node:assert/strict";
import test from "node:test";

import { buildProfileExtractionContext } from "./profile-extraction-context.ts";
import { createDefaultRecommendationProfile } from "./profile-types.ts";

test("excludes accumulated search, revision, archive, and wishlist data", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.searchSnapshots = [
        {
            searchId: "search-1",
            cycleId: "cycle-1",
            searchedAt: "2026-07-28T00:00:00.000Z",
            filteringRuleVersion: "test",
            requestBody: { cars: "x".repeat(200_000) },
            rawCandidateCount: 1,
            candidates: [],
            rankings: [],
        },
    ];
    profile.activeCycle.revisions = [
        {
            operation: "add",
            field: "budgetMax",
            previousValue: null,
            value: 600000,
            status: "explicit",
            evidence: { messageId: "m1", text: "งบ 600000" },
            reason: "x".repeat(200_000),
            model: "test",
            promptVersion: "test",
            occurredAt: "2026-07-28T00:00:00.000Z",
        },
    ];
    profile.cycleHistory = [
        {
            cycle: profile.activeCycle,
            requirementSnapshot: {
                budgetMin: null,
                budgetMax: 600000,
                preferredBrands: [],
                avoidBrands: [],
                preferredBodyTypes: [],
                yearMin: null,
                yearMax: null,
                transmission: null,
                maxMileage: null,
            },
            closedAt: "2026-07-28T00:00:00.000Z",
            closeReason: null,
        },
    ];
    profile.wishlist = [
        {
            vehicleId: "car-1",
            searchId: "search-1",
            selectedAt: "2026-07-28T00:00:00.000Z",
            facts: {
                carId: "car-1",
                title: "x".repeat(200_000),
                price: 600000,
                year: 2022,
                mileageKm: 20000,
                bodyType: "sedan",
                brand: "toyota",
                model: "test",
                fuel: null,
                transmission: "auto",
                features: [],
                highlights: [],
            },
        },
    ];

    const context = buildProfileExtractionContext({
        messageId: "message-1",
        message: "ราคาและเลขไมล์สำคัญเท่ากัน",
        currentUnderstanding: profile,
    });
    const serialized = JSON.stringify(context);

    assert.equal(serialized.includes("searchSnapshots"), false);
    assert.equal(serialized.includes("revisions"), false);
    assert.equal(serialized.includes("cycleHistory"), false);
    assert.equal(serialized.includes("wishlist"), false);
    assert.ok(serialized.length < 10_000);
    assert.equal(context.currentUnderstanding.criteria.budgetMax, null);
});

test("keeps current requirements while bounding free text and state", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    profile.preferredBrands = ["toyota"];
    profile.activeCycle.usageContext = [
        {
            value: "commuting",
            status: "explicit",
            evidence: [],
            reason: "ใช้ไปทำงาน",
        },
    ];

    const context = buildProfileExtractionContext({
        messageId: "message-2",
        message: `ต้น${"x".repeat(20_000)}ท้าย`,
        previousQuestion: "q".repeat(5_000),
        currentUnderstanding: profile,
        questionState: Object.fromEntries(
            Array.from({ length: 80 }, (_, index) => [
                `question-${index}`,
                "asked",
            ])
        ),
    });

    assert.equal(context.currentUnderstanding.criteria.budgetMax, 600000);
    assert.deepEqual(
        context.currentUnderstanding.criteria.preferredBrands,
        ["toyota"]
    );
    assert.equal(
        context.currentUnderstanding.activeCycle.usageContext[0].value,
        "commuting"
    );
    assert.ok(context.message.length <= 12_000);
    assert.match(context.message, /^ต้น/);
    assert.match(context.message, /ท้าย$/);
    assert.ok(context.previousQuestion.length <= 2_000);
    assert.equal(Object.keys(context.questionState).length, 50);
});
