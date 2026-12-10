import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    acceptTemporaryScenario,
    acceptTemporaryScenarioPartial,
    attachScenarioSearchProfile,
    describeTemporaryScenario,
    discardTemporaryScenario,
    profileWithTemporaryScenario,
    upsertTemporaryScenario,
} from "./temporary-scenario.ts";
import { isReturningSearchMessage } from "./returning-search-message.ts";

function mainProfile() {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    profile.preferredBrands = ["toyota"];
    profile.preferredBodyTypes = ["sedan"];
    profile.yearMin = 2018;
    profile.transmission = "auto";
    profile.maxMileage = 40000;
    profile.activeCycle.cycleId = "cycle-1";
    profile.activeCycle.mustHave = [
        {
            factor: "bodyType",
            expectedValue: "sedan",
            status: "confirmed",
            evidence: [],
            reason: null,
        },
    ];
    return profile;
}

function extractedCriteria(overrides = {}) {
    return {
        budgetMin: null,
        budgetMax: null,
        preferredBrands: [],
        avoidBrands: [],
        preferredBodyTypes: [],
        yearMin: null,
        yearMax: null,
        transmission: null,
        maxMileage: null,
        ...overrides,
    };
}

test("keeps main requirements unchanged while searching with scenario criteria", () => {
    const main = mainProfile();
    const scenario = upsertTemporaryScenario({
        profile: main,
        extractedCriteria: extractedCriteria({
            budgetMax: 700000,
        }),
        message: "ถ้าเป็น SUV และเพิ่มงบเป็น 700,000 บาทล่ะ",
        messageId: "message-1",
        now: "2026-07-28T01:00:00.000Z",
        createScenarioId: () => "scenario-1",
    });
    const effective = profileWithTemporaryScenario(scenario);

    assert.equal(scenario.budgetMax, 600000);
    assert.deepEqual(scenario.preferredBodyTypes, ["sedan"]);
    assert.equal(effective.budgetMax, 700000);
    assert.deepEqual(effective.preferredBodyTypes, ["mpv-suv"]);
    assert.equal(effective.activeCycle.mustHave.length, 0);
    assert.deepEqual(
        scenario.activeCycle.temporaryScenario.changedFields.sort(),
        ["budgetMax", "preferredBodyTypes"].sort()
    );
    assert.equal(
        describeTemporaryScenario(scenario),
        "งบไม่เกิน 700,000 บาท และ รถ SUV/MPV"
    );
    assert.equal(describeTemporaryScenario(scenario).includes("mpv-suv"), false);
});

test("accepts all, accepts only explicit fields, or discards without corrupting base", () => {
    const scenario = upsertTemporaryScenario({
        profile: mainProfile(),
        extractedCriteria: extractedCriteria({
            budgetMax: 700000,
            preferredBodyTypes: ["mpv-suv"],
        }),
        message: "ถ้าเป็น SUV และเพิ่มงบเป็น 700,000 บาทล่ะ",
        messageId: "message-1",
        now: "2026-07-28T01:00:00.000Z",
        createScenarioId: () => "scenario-1",
    });

    const all = acceptTemporaryScenario(
        scenario,
        "2026-07-28T01:05:00.000Z"
    );
    assert.equal(all.budgetMax, 700000);
    assert.deepEqual(all.preferredBodyTypes, ["mpv-suv"]);
    assert.equal(all.activeCycle.temporaryScenario, null);

    const partial = acceptTemporaryScenarioPartial({
        profile: scenario,
        extractedCriteria: extractedCriteria({
            preferredBodyTypes: ["mpv-suv"],
        }),
        now: "2026-07-28T01:05:00.000Z",
    });
    assert.equal(partial.budgetMax, 600000);
    assert.deepEqual(partial.preferredBodyTypes, ["mpv-suv"]);

    const discarded = discardTemporaryScenario(
        scenario,
        "2026-07-28T01:05:00.000Z"
    );
    assert.equal(discarded.budgetMax, 600000);
    assert.deepEqual(discarded.preferredBodyTypes, ["sedan"]);
    assert.equal(discarded.activeCycle.temporaryScenario, null);
});

test("attaches scenario search snapshots without replacing main criteria", () => {
    const scenario = upsertTemporaryScenario({
        profile: mainProfile(),
        extractedCriteria: extractedCriteria({ budgetMax: 700000 }),
        message: "ลองเพิ่มงบเป็น 700,000 บาท",
        messageId: "message-1",
        now: "2026-07-28T01:00:00.000Z",
        createScenarioId: () => "scenario-1",
    });
    const searched = profileWithTemporaryScenario(scenario);
    searched.activeCycle.searchSnapshots = [
        {
            searchId: "search-1",
            cycleId: "cycle-1",
            scenarioId: "scenario-1",
            searchedAt: "2026-07-28T01:01:00.000Z",
            filteringRuleVersion: "filter-1",
            requestBody: {},
            rawCandidateCount: 0,
            candidates: [],
            rankings: [],
        },
    ];

    const merged = attachScenarioSearchProfile({
        mainProfile: scenario,
        searchedProfile: searched,
    });

    assert.equal(merged.budgetMax, 600000);
    assert.equal(merged.activeCycle.searchSnapshots[0].scenarioId, "scenario-1");
});

test("returning to prior choices discards What-if without committing its budget", () => {
    const scenario = upsertTemporaryScenario({
        profile: mainProfile(),
        extractedCriteria: extractedCriteria({
            budgetMax: 700000,
            preferredBodyTypes: ["mpv-suv"],
        }),
        message: "ถ้าเป็น SUV และเพิ่มงบเป็น 700,000 บาทล่ะ",
        messageId: "message-what-if",
        now: "2026-07-28T01:00:00.000Z",
        createScenarioId: () => "scenario-returning",
    });
    const returningMessage = "ช่วยแนะนำรถตามที่คุยกันไว้ต่อ";

    assert.equal(isReturningSearchMessage(returningMessage), true);
    const restored = discardTemporaryScenario(
        scenario,
        "2026-07-28T01:10:00.000Z"
    );

    assert.equal(restored.budgetMax, 600000);
    assert.deepEqual(restored.preferredBodyTypes, ["sedan"]);
    assert.equal(restored.activeCycle.temporaryScenario, null);
});
