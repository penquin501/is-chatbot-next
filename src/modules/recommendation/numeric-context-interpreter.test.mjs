import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    interpretNumericContext,
    NUMERIC_CLARIFICATION_QUESTION_KEY,
} from "./numeric-context-interpreter.ts";

const now = "2026-07-27T12:00:00.000Z";

function decide(message, profile = createDefaultRecommendationProfile(), previousQuestion = "") {
    return interpretNumericContext({
        message,
        previousQuestion,
        profile,
        now,
    });
}

function changeValue(decision, field) {
    assert.equal(decision.kind, "resolved");
    return decision.proposal.changes.find((change) => change.field === field)
        ?.value;
}

test("uses a clear previous mileage question for a number-only answer", () => {
    const decision = decide(
        "40000",
        createDefaultRecommendationProfile(),
        "คุณยอมรับเลขไมล์สูงสุดประมาณกี่กิโลเมตรครับ?"
    );

    assert.equal(changeValue(decision, "maxMileage"), 40000);
});

test("asks once and keeps an unprompted number out of the profile", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    const decision = decide("40000", profile);

    assert.equal(decision.kind, "clarify");
    assert.equal(decision.profile.budgetMax, 600000);
    assert.equal(decision.profile.maxMileage, null);
    assert.equal(
        decision.profile.activeCycle.pendingNumericClarification.numericValue,
        40000
    );
    assert.equal(
        decision.profile.activeCycle.questionState[
            NUMERIC_CLARIFICATION_QUESTION_KEY
        ],
        "asked"
    );
});

test("resolves a pending number as mileage and does not ask again", () => {
    const first = decide("40000");
    assert.equal(first.kind, "clarify");

    const second = decide("หมายถึงเลขไมล์ครับ", first.profile);
    assert.equal(changeValue(second, "maxMileage"), 40000);
    assert.equal(second.profile.activeCycle.pendingNumericClarification, null);
    assert.equal(
        second.profile.activeCycle.questionState[
            NUMERIC_CLARIFICATION_QUESTION_KEY
        ],
        "answered"
    );
});

test("discards a pending clarification when the user changes topic", () => {
    const first = decide("40000");
    assert.equal(first.kind, "clarify");

    const second = decide("ขอ Toyota ครับ", first.profile);
    assert.equal(second.kind, "proceed");
    assert.equal(second.profile.activeCycle.pendingNumericClarification, null);
    assert.equal(
        second.profile.activeCycle.questionState[
            NUMERIC_CLARIFICATION_QUESTION_KEY
        ],
        "skipped"
    );
});

test("treats a plausible four-digit number as a minimum vehicle year", () => {
    const decision = decide("2018");
    assert.equal(changeValue(decision, "yearMin"), 2018);
});

test("supports exact, approximate, range, and unrestricted year language", () => {
    const exact = decide("ปี 2018 เท่านั้น");
    assert.equal(changeValue(exact, "yearMin"), 2018);
    assert.equal(changeValue(exact, "yearMax"), 2018);

    const approximate = decide("ประมาณปี 2018");
    assert.equal(changeValue(approximate, "yearMin"), 2017);
    assert.equal(changeValue(approximate, "yearMax"), 2019);

    const range = decide("2018-2020");
    assert.equal(changeValue(range, "yearMin"), 2018);
    assert.equal(changeValue(range, "yearMax"), 2020);

    const profile = createDefaultRecommendationProfile();
    profile.yearMin = 2018;
    profile.yearMax = 2020;
    const unrestricted = decide("ปีไหนก็ได้", profile);
    assert.equal(unrestricted.kind, "resolved");
    assert.ok(
        unrestricted.proposal.changes.every(
            (change) => change.operation === "remove"
        )
    );
});

test("uses explicit mileage and budget units without clarification", () => {
    assert.equal(changeValue(decide("40,000 กม."), "maxMileage"), 40000);
    assert.equal(changeValue(decide("600,000 บาท"), "budgetMax"), 600000);
});

test("asks before accepting a contextually abnormal mileage value", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    const decision = decide(
        "600000",
        profile,
        "รับเลขไมล์สูงสุดได้ประมาณกี่กิโลเมตรครับ?"
    );

    assert.equal(decision.kind, "clarify");
});

test("a correction restores the previous budget and moves the value to mileage", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 40000;
    profile.activeCycle.revisions.push({
        operation: "update",
        field: "budgetMax",
        previousValue: 600000,
        value: 40000,
        status: "explicit",
        evidence: { messageId: "old", text: "40000" },
        reason: "old misunderstanding",
        model: "old",
        promptVersion: "old",
        occurredAt: now,
    });

    const decision = decide(
        "ไม่ใช่ 40000 หมายถึงเลขไมล์ ขอเกียร์ auto",
        profile
    );

    assert.equal(changeValue(decision, "maxMileage"), 40000);
    assert.equal(changeValue(decision, "budgetMax"), 600000);
    assert.equal(changeValue(decision, "transmission"), "auto");
});
