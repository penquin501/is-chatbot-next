import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    applyExtractionToRecommendationCycle,
    applyPendingRestartCriteria,
    cancelRecommendationRestart,
    confirmRecommendationRestart,
    RESTART_CANCELLED_MESSAGE,
    RESTART_CONFIRMATION_MESSAGE,
    RESTART_FAILED_MESSAGE,
    RESTART_SUCCESS_MESSAGE,
    requestRecommendationRestart,
} from "./recommendation-cycle.ts";

const context = (messageId, now = "2026-07-21T10:00:00.000Z") => ({
    messageId,
    now,
    createCycleId: () => `cycle-${messageId}`,
});

const legacyCriteria = (profile) => ({
    budgetMin: profile.budgetMin,
    budgetMax: profile.budgetMax,
    preferredBrands: profile.preferredBrands,
    avoidBrands: profile.avoidBrands,
    preferredBodyTypes: profile.preferredBodyTypes,
    yearMin: profile.yearMin,
    yearMax: profile.yearMax,
    transmission: profile.transmission,
    maxMileage: profile.maxMileage,
});

test("starts one active cycle and records extracted requirements", () => {
    const profile = createDefaultRecommendationProfile();
    const updated = applyExtractionToRecommendationCycle(
        profile,
        {
            conversationAction: "provide_info",
            changes: [],
            usageContext: [{ value: "family", source: "explicit", evidenceText: "รถครอบครัว", reason: "stated use" }],
            concerns: [],
            mustHave: [],
            preferences: [],
            importanceResolution: "unresolved",
            skippedQuestionKey: null,
            legacyCriteria: legacyCriteria(profile),
            rankingMode: "comparison_only",
        },
        { ...context("m1"), model: "mock", promptVersion: "test", isReady: false }
    );

    assert.equal(updated.activeCycle.cycleId, "cycle-m1");
    assert.equal(updated.activeCycle.status, "collecting");
    assert.equal(updated.activeCycle.usageContext[0].evidence[0].messageId, "m1");
});

test("keeps requirements collected in earlier turns", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-old";
    profile.activeCycle.status = "collecting";
    profile.activeCycle.concerns.push({
        value: "maintenance cost",
        status: "explicit",
        evidence: [{ messageId: "old", text: "ค่าดูแล" }],
        reason: "stated earlier",
    });

    const updated = applyExtractionToRecommendationCycle(
        profile,
        {
            conversationAction: "provide_info",
            changes: [],
            usageContext: [],
            concerns: [],
            mustHave: [],
            preferences: [],
            importanceResolution: "not_applicable",
            skippedQuestionKey: null,
            legacyCriteria: legacyCriteria(profile),
            rankingMode: "comparison_only",
        },
        { ...context("m-next"), model: "mock", promptVersion: "test", isReady: false }
    );

    assert.equal(updated.activeCycle.concerns[0].value, "maintenance cost");
});

test("keeps unresolved importance pending without changing ranking preferences", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.preferences = [
        {
            factor: "price",
            weight: 0.5,
            status: "explicit",
            evidenceMessageIds: ["old"],
            reason: "previous preference",
            model: "mock",
            promptVersion: "test",
            calculatedAt: "2026-07-21T09:00:00.000Z",
        },
    ];

    const updated = applyExtractionToRecommendationCycle(
        profile,
        {
            conversationAction: "provide_info",
            changes: [],
            usageContext: [],
            concerns: [],
            mustHave: [],
            preferences: [
                {
                    factor: "mileage",
                    rawWeight: null,
                    weight: null,
                    importance: "unclear",
                    source: "explicit",
                    evidenceText: "เลขไมล์ไม่สำคัญเท่าเรื่องอื่น",
                    reason: "ยังไม่ได้ระบุปัจจัยที่สำคัญกว่า",
                },
            ],
            importanceResolution: "unresolved",
            skippedQuestionKey: null,
            legacyCriteria: legacyCriteria(profile),
            rankingMode: "comparison_only",
        },
        {
            ...context("m-importance"),
            model: "mock",
            promptVersion: "test",
            isReady: true,
        }
    );

    assert.deepEqual(
        updated.activeCycle.preferences.map((item) => item.factor),
        ["price"]
    );
    assert.deepEqual(updated.activeCycle.pendingImportanceClarification, {
        factors: ["mileage"],
        evidenceText: "เลขไมล์ไม่สำคัญเท่าเรื่องอื่น",
        sourceMessageId: "m-importance",
        askedAt: "2026-07-21T10:00:00.000Z",
    });
    assert.equal(
        updated.activeCycle.questionState.importance_clarification,
        "asked"
    );
});

test("clears pending importance after the model resolves the relationship", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.pendingImportanceClarification = {
        factors: ["mileage"],
        evidenceText: "เลขไมล์ไม่สำคัญเท่าเรื่องอื่น",
        sourceMessageId: "m-old",
        askedAt: "2026-07-21T09:00:00.000Z",
    };

    const updated = applyExtractionToRecommendationCycle(
        profile,
        {
            conversationAction: "provide_info",
            changes: [],
            usageContext: [],
            concerns: [],
            mustHave: [],
            preferences: [
                {
                    factor: "price",
                    rawWeight: 1,
                    weight: 1,
                    importance: "primary",
                    source: "explicit",
                    evidenceText: "ราคา",
                    reason: "ผู้ใช้ระบุปัจจัยที่สำคัญกว่า",
                },
            ],
            importanceResolution: "ranked",
            skippedQuestionKey: null,
            legacyCriteria: legacyCriteria(profile),
            rankingMode: "personalized",
        },
        {
            ...context("m-resolved"),
            model: "mock",
            promptVersion: "test",
            isReady: true,
        }
    );

    assert.equal(updated.activeCycle.pendingImportanceClarification, null);
    assert.equal(updated.activeCycle.preferences[0].factor, "price");
});

test("search-now makes the current cycle ready with available information", () => {
    const profile = createDefaultRecommendationProfile();
    const updated = applyExtractionToRecommendationCycle(
        profile,
        {
            conversationAction: "search_now",
            changes: [],
            usageContext: [],
            concerns: [],
            mustHave: [],
            preferences: [],
            importanceResolution: "not_applicable",
            skippedQuestionKey: null,
            legacyCriteria: legacyCriteria(profile),
            rankingMode: "comparison_only",
        },
        { ...context("m-search"), model: "mock", promptVersion: "test", isReady: false }
    );

    assert.equal(updated.activeCycle.status, "ready");
    assert.equal(updated.activeCycle.rankingMode, "comparison_only");
});

test("marks a skipped question once inside the active cycle", () => {
    const profile = createDefaultRecommendationProfile();
    const updated = applyExtractionToRecommendationCycle(
        profile,
        {
            conversationAction: "skip",
            changes: [],
            usageContext: [],
            concerns: [],
            mustHave: [],
            preferences: [],
            importanceResolution: "not_applicable",
            skippedQuestionKey: "budget_maximum",
            legacyCriteria: legacyCriteria(profile),
            rankingMode: "comparison_only",
        },
        { ...context("m-skip"), model: "mock", promptVersion: "test", isReady: false }
    );

    assert.equal(updated.activeCycle.questionState.budget_maximum, "skipped");
});

test("restart request never clears the current requirements", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 500000;
    profile.activeCycle.cycleId = "cycle-old";
    profile.activeCycle.status = "ready";

    const pending = requestRecommendationRestart(profile, context("m2"));

    assert.equal(pending.activeCycle.status, "restart_pending");
    assert.equal(pending.budgetMax, 500000);
    assert.equal(pending.cycleHistory.length, 0);
});

const pendingResetCriteria = {
    sourceMessageId: "reset-message",
    capturedAt: "2026-07-21T10:00:00.000Z",
    legacyCriteria: {
        budgetMin: null,
        budgetMax: 700000,
        preferredBrands: [],
        avoidBrands: [],
        preferredBodyTypes: ["pickup-truck"],
        yearMin: null,
        yearMax: null,
        transmission: null,
        maxMileage: null,
    },
    usageContext: [],
    concerns: [{
        value: "ขนของ",
        source: "explicit",
        evidenceText: "ไว้ขนของ",
        reason: "ระบุการใช้งานใหม่",
    }],
    mustHave: [],
    preferences: [],
    importanceResolution: "not_applicable",
    rankingMode: "comparison_only",
    model: "mock",
    promptVersion: "test",
};

test("holds new reset criteria without replacing the old cycle", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 500000;
    profile.preferredBodyTypes = ["sedan"];
    profile.activeCycle.cycleId = "cycle-old";
    profile.activeCycle.status = "ready";

    const pending = requestRecommendationRestart(
        profile,
        context("reset-message"),
        pendingResetCriteria
    );

    assert.equal(pending.budgetMax, 500000);
    assert.deepEqual(pending.preferredBodyTypes, ["sedan"]);
    assert.deepEqual(
        pending.activeCycle.pendingRestartCriteria.legacyCriteria,
        pendingResetCriteria.legacyCriteria
    );
});

test("cancelled restart discards the pending new criteria", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 500000;
    profile.activeCycle.cycleId = "cycle-old";
    profile.activeCycle.status = "ready";

    const pending = requestRecommendationRestart(
        profile,
        context("reset-message"),
        pendingResetCriteria
    );
    const cancelled = cancelRecommendationRestart(
        pending,
        { now: "2026-07-21T10:01:00.000Z" },
        "cancelled"
    );

    assert.equal(cancelled.activeCycle.pendingRestartCriteria, null);
    assert.equal(cancelled.budgetMax, 500000);
});

test("confirmed restart applies pending criteria to the new cycle", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 500000;
    profile.preferredBodyTypes = ["sedan"];
    profile.activeCycle.cycleId = "cycle-old";
    profile.activeCycle.status = "ready";

    const pending = requestRecommendationRestart(
        profile,
        context("reset-message"),
        pendingResetCriteria
    );
    const clean = confirmRecommendationRestart(
        pending,
        context("confirm-message", "2026-07-21T10:02:00.000Z")
    );
    const restarted = applyPendingRestartCriteria(
        clean,
        pendingResetCriteria,
        context("confirm-message", "2026-07-21T10:02:00.000Z")
    );

    assert.equal(restarted.budgetMax, 700000);
    assert.deepEqual(restarted.preferredBodyTypes, ["pickup-truck"]);
    assert.equal(restarted.activeCycle.budget.maximum, 700000);
    assert.equal(restarted.activeCycle.concerns[0].value, "ขนของ");
    assert.equal(restarted.activeCycle.pendingRestartCriteria, null);
    assert.equal(restarted.cycleHistory[0].requirementSnapshot.budgetMax, 500000);
});

test("an unanswered confirmation is skipped without asking again or clearing data", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 500000;
    profile.activeCycle.cycleId = "cycle-old";
    profile.activeCycle.status = "ready";
    const pending = requestRecommendationRestart(profile, context("m2"));
    const continued = cancelRecommendationRestart(pending, { now: "2026-07-21T10:01:00.000Z" }, "skipped");

    assert.equal(continued.activeCycle.status, "ready");
    assert.equal(continued.activeCycle.questionState.restart_confirmation, "skipped");
    assert.equal(continued.budgetMax, 500000);
});

test("confirmed restart archives the old cycle and starts a clean cycle in the same profile", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 500000;
    profile.activeCycle.cycleId = "cycle-old";
    profile.activeCycle.status = "recommended";
    profile.longTermProfile.communicationPreferences.preferredStyle = "concise";
    const pending = requestRecommendationRestart(profile, context("m2"));
    const restarted = confirmRecommendationRestart(pending, context("m3", "2026-07-21T10:02:00.000Z"));

    assert.equal(restarted.activeCycle.cycleId, "cycle-m3");
    assert.equal(restarted.activeCycle.status, "collecting");
    assert.equal(restarted.budgetMax, null);
    assert.equal(restarted.cycleHistory.length, 1);
    assert.equal(restarted.cycleHistory[0].requirementSnapshot.budgetMax, 500000);
    assert.equal(restarted.longTermProfile.communicationPreferences.preferredStyle, "concise");
});

test("cancelled restart restores the previous cycle status", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-old";
    profile.activeCycle.status = "recommended";
    const pending = requestRecommendationRestart(profile, context("m4"));
    const restored = cancelRecommendationRestart(pending, { now: "2026-07-21T10:03:00.000Z" }, "cancelled");

    assert.equal(restored.activeCycle.status, "recommended");
    assert.equal(restored.activeCycle.questionState.restart_confirmation, "answered");
});

test("a search request after booking starts a new cycle and archives the completed one", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    profile.activeCycle.cycleId = "cycle-booked";
    profile.activeCycle.status = "completed";
    profile.activeCycle.startedAt = "2026-07-28T00:00:00.000Z";
    profile.activeCycle.searchSnapshots = [{
        searchId: "search-old",
        cycleId: "cycle-booked",
        searchedAt: "2026-07-28T00:10:00.000Z",
        filteringRuleVersion: "test",
        requestBody: {},
        rawCandidateCount: 0,
        candidates: [],
        rankings: [],
    }];

    const updated = applyExtractionToRecommendationCycle(
        profile,
        {
            conversationAction: "search_now",
            changes: [],
            usageContext: [],
            concerns: [],
            mustHave: [],
            preferences: [],
            importanceResolution: "not_applicable",
            skippedQuestionKey: null,
            legacyCriteria: legacyCriteria(profile),
            rankingMode: "comparison_only",
        },
        {
            messageId: "message-next-search",
            now: "2026-07-28T02:00:00.000Z",
            createCycleId: () => "cycle-next",
            model: "test-model",
            promptVersion: "test-prompt",
            isReady: true,
        }
    );

    assert.equal(updated.activeCycle.cycleId, "cycle-next");
    assert.equal(updated.activeCycle.status, "ready");
    assert.equal(updated.activeCycle.searchSnapshots.length, 0);
    assert.equal(updated.cycleHistory.at(-1)?.cycle.cycleId, "cycle-booked");
    assert.equal(updated.cycleHistory.at(-1)?.closeReason, "booking_completed");
    assert.equal(updated.budgetMax, 600000);
});

test("uses the PO-approved restart messages", () => {
    assert.equal(
        RESTART_CONFIRMATION_MESSAGE,
        "ต้องการให้ผมเริ่มหารถให้ใหม่ตั้งแต่ต้นใช่ไหมครับ? ถ้ายืนยัน ผมจะไม่นำเงื่อนไขและรถที่แนะนำไว้ก่อนหน้านี้มาใช้ต่อครับ"
    );
    assert.equal(
        RESTART_SUCCESS_MESSAGE,
        "ได้ครับ งั้นเราเริ่มกันใหม่ ครั้งนี้อยากให้ผมช่วยหารถแบบไหนให้ครับ?"
    );
    assert.equal(
        RESTART_CANCELLED_MESSAGE,
        "ได้ครับ งั้นเราดูรถจากความต้องการเดิมกันต่อครับ"
    );
    assert.equal(
        RESTART_FAILED_MESSAGE,
        "ตอนนี้ผมยังเริ่มการค้นหาใหม่ให้ไม่ได้ครับ ความต้องการเดิมยังถูกเก็บไว้อย่างปลอดภัย กรุณาลองอีกครั้งภายหลังครับ"
    );
});
