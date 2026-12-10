import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    applyLongTermPreferenceAction,
    LONG_TERM_PREFERENCE_QUESTION_KEY,
    planLongTermPreferenceQuestion,
} from "./long-term-preference-policy.ts";

function profile() {
    const value = createDefaultRecommendationProfile();
    value.activeCycle.cycleId = "cycle-new";
    value.cycleHistory.push({
        cycle: {
            ...createDefaultRecommendationProfile().activeCycle,
            cycleId: "cycle-old",
            status: "closed",
        },
        requirementSnapshot: {
            budgetMin: null,
            budgetMax: 600000,
            preferredBrands: ["honda"],
            avoidBrands: [],
            preferredBodyTypes: ["sedan"],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
        closedAt: "2026-07-26T00:00:00.000Z",
        closeReason: null,
    });
    value.longTermProfile.confirmedPreferences.push({
        value: "รถที่ดูแลง่าย",
        status: "confirmed",
        evidence: [{ messageId: "old", text: "ชอบรถที่ดูแลง่าย" }],
        reason: "ผู้ใช้เคยยืนยัน",
    });
    return value;
}

function action(kind) {
    return {
        action: kind,
        value: "รถที่ดูแลง่าย",
        evidenceText: kind === "suggest" ? "ใช้เดินทางทุกวัน" : "ใช่",
        reason: "test",
    };
}

test("asks one relevant confirmed preference only after a reset", () => {
    const first = planLongTermPreferenceQuestion({
        profile: profile(),
        action: action("suggest"),
        conversationAction: "provide_info",
    });
    const repeated = planLongTermPreferenceQuestion({
        profile: first.profile,
        action: action("suggest"),
        conversationAction: "provide_info",
    });

    assert.match(first.deterministicQuestion, /รถที่ดูแลง่าย/);
    assert.equal(
        first.profile.activeCycle.questionState[
            LONG_TERM_PREFERENCE_QUESTION_KEY
        ],
        "asked"
    );
    assert.equal(repeated.deterministicQuestion, null);
});

test("never asks an invented preference or delays explicit search-now", () => {
    const invented = planLongTermPreferenceQuestion({
        profile: profile(),
        action: { ...action("suggest"), value: "รถยุโรป" },
        conversationAction: "provide_info",
    });
    const searchNow = planLongTermPreferenceQuestion({
        profile: profile(),
        action: action("suggest"),
        conversationAction: "search_now",
    });

    assert.equal(invented.deterministicQuestion, null);
    assert.equal(searchNow.deterministicQuestion, null);
});

test("acceptance copies the preference only into the active cycle", () => {
    const asked = planLongTermPreferenceQuestion({
        profile: profile(),
        action: action("suggest"),
        conversationAction: "provide_info",
    }).profile;
    const accepted = applyLongTermPreferenceAction({
        profile: asked,
        action: action("accept"),
        messageId: "answer",
        now: "2026-07-26T01:00:00.000Z",
        model: "mock",
        promptVersion: "test",
        conversationAction: "provide_info",
    });

    assert.equal(accepted.activeCycle.preferences[0].factor, "รถที่ดูแลง่าย");
    assert.equal(accepted.activeCycle.preferences[0].status, "confirmed");
    assert.equal(accepted.longTermProfile.confirmedPreferences.length, 1);
    assert.equal(
        accepted.activeCycle.questionState[
            LONG_TERM_PREFERENCE_QUESTION_KEY
        ],
        "answered"
    );
});

test("cycle decline keeps long-term data while explicit delete removes it", () => {
    const asked = planLongTermPreferenceQuestion({
        profile: profile(),
        action: action("suggest"),
        conversationAction: "provide_info",
    }).profile;
    const declined = applyLongTermPreferenceAction({
        profile: asked,
        action: action("decline_cycle"),
        messageId: "decline",
        now: "2026-07-26T01:00:00.000Z",
        model: "mock",
        promptVersion: "test",
        conversationAction: "provide_info",
    });
    const askedAgain = {
        ...asked,
        activeCycle: {
            ...asked.activeCycle,
            questionState: {
                [LONG_TERM_PREFERENCE_QUESTION_KEY]: "asked",
            },
        },
    };
    const deleted = applyLongTermPreferenceAction({
        profile: askedAgain,
        action: action("delete"),
        messageId: "delete",
        now: "2026-07-26T01:00:00.000Z",
        model: "mock",
        promptVersion: "test",
        conversationAction: "provide_info",
    });

    assert.equal(declined.longTermProfile.confirmedPreferences.length, 1);
    assert.equal(deleted.longTermProfile.confirmedPreferences.length, 0);
});

test("skip clears pending state and cannot trigger another question this cycle", () => {
    const asked = planLongTermPreferenceQuestion({
        profile: profile(),
        action: action("suggest"),
        conversationAction: "provide_info",
    }).profile;
    const skipped = applyLongTermPreferenceAction({
        profile: asked,
        action: action("skip"),
        messageId: "skip",
        now: "2026-07-26T01:00:00.000Z",
        model: "mock",
        promptVersion: "test",
        conversationAction: "skip",
    });

    assert.equal(skipped.activeCycle.pendingLongTermPreference, null);
    assert.equal(
        skipped.activeCycle.questionState[LONG_TERM_PREFERENCE_QUESTION_KEY],
        "skipped"
    );
});

test("generic skip also clears a pending opt-in without asking again", () => {
    const asked = planLongTermPreferenceQuestion({
        profile: profile(),
        action: action("suggest"),
        conversationAction: "provide_info",
    }).profile;
    const skipped = applyLongTermPreferenceAction({
        profile: asked,
        action: null,
        messageId: "skip",
        now: "2026-07-26T01:00:00.000Z",
        model: "mock",
        promptVersion: "test",
        conversationAction: "skip",
    });

    assert.equal(skipped.activeCycle.pendingLongTermPreference, null);
    assert.equal(
        skipped.activeCycle.questionState[LONG_TERM_PREFERENCE_QUESTION_KEY],
        "skipped"
    );
});
