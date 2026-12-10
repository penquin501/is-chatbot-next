import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    FEEDBACK_REASON_QUESTION_KEY,
    planNextQuestion,
} from "./question-policy.ts";

test("asks only one missing topic and marks it before the response", () => {
    const result = planNextQuestion({
        profile: createDefaultRecommendationProfile(),
        missingFields: ["budget", "preference"],
        conversationAction: "provide_info",
        userMessage: "อยากได้รถครอบครัว",
    });

    assert.deepEqual(result.askableMissingFields, ["budget"]);
    assert.equal(result.profile.activeCycle.questionState.budget, "asked");
    assert.equal(result.profile.activeCycle.questionState.preference, undefined);
});

test("never asks an already asked or skipped topic again", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.questionState = {
        budget: "asked",
        preference: "skipped",
    };
    const result = planNextQuestion({
        profile,
        missingFields: ["budget", "preference"],
        conversationAction: "provide_info",
        userMessage: "ยังไม่แน่ใจ",
    });

    assert.deepEqual(result.askableMissingFields, []);
    assert.equal(result.questionKey, null);
});

test("marks an asked question answered when profile now contains its answer", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.questionState.budget = "asked";
    profile.budgetMax = 500000;
    const result = planNextQuestion({
        profile,
        missingFields: ["preference"],
        conversationAction: "provide_info",
        userMessage: "งบห้าแสน",
    });

    assert.equal(result.profile.activeCycle.questionState.budget, "answered");
});

test("search-now skips every optional follow-up", () => {
    const result = planNextQuestion({
        profile: createDefaultRecommendationProfile(),
        missingFields: ["budget", "preference", "year"],
        conversationAction: "search_now",
        userMessage: "หาเลย",
    });

    assert.deepEqual(result.askableMissingFields, []);
    assert.equal(result.deterministicQuestion, null);
});

test("asks a terse negative-feedback reason once", () => {
    const first = planNextQuestion({
        profile: createDefaultRecommendationProfile(),
        missingFields: [],
        conversationAction: "provide_info",
        userMessage: "ยังไม่ตรงใจ",
    });
    const second = planNextQuestion({
        profile: first.profile,
        missingFields: [],
        conversationAction: "provide_info",
        userMessage: "ยังไม่ตรงใจ",
    });

    assert.match(first.deterministicQuestion, /ถ้าสะดวก/);
    assert.equal(
        first.profile.activeCycle.questionState[FEEDBACK_REASON_QUESTION_KEY],
        "asked"
    );
    assert.equal(second.deterministicQuestion, null);
});

test("does not ask why when feedback already includes a reason", () => {
    const result = planNextQuestion({
        profile: createDefaultRecommendationProfile(),
        missingFields: [],
        conversationAction: "provide_info",
        userMessage: "ไม่ชอบเพราะราคาแพงไป",
    });

    assert.equal(result.deterministicQuestion, null);
});
