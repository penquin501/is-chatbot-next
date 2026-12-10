import assert from "node:assert/strict";
import test from "node:test";

import {
    PHASE_A_PILOT_CONDITIONS,
    PHASE_A_PILOT_PROFILE_IDS,
    isPilotClarificationTargetSupported,
    reEvaluatePhaseARunResult,
} from "./phase-a-pilot.ts";
import { evaluateRequirementUnderstanding } from "./requirement-understanding-evaluator.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

test("pilot matrix is exactly three profiles by three locked conditions", () => {
    assert.deepEqual(PHASE_A_PILOT_PROFILE_IDS, [
        "SP-S-01",
        "SP-C-01",
        "SP-A-01",
    ]);
    assert.equal(PHASE_A_PILOT_CONDITIONS.length, 3);
    assert.equal(
        new Set(PHASE_A_PILOT_CONDITIONS.map((item) => item.provider)).size,
        3
    );
    assert.equal(
        PHASE_A_PILOT_PROFILE_IDS.length * PHASE_A_PILOT_CONDITIONS.length,
        9
    );
});

test("pilot conditions keep the locked provider/model matrix", () => {
    assert.deepEqual(
        PHASE_A_PILOT_CONDITIONS.map(({ provider, model }) => ({
            provider,
            model,
        })),
        [
            { provider: "openai", model: "gpt-5.6-luna" },
            { provider: "anthropic", model: "claude-sonnet-5" },
            {
                provider: "openrouter",
                model: "qwen/qwen3-235b-a22b-2507",
            },
        ]
    );
});

test("evaluator treats Thai sedan terminology as the canonical body type", () => {
    const profile = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (item) => item.id === "SP-S-01"
    );
    assert.ok(profile);
    const result = evaluateRequirementUnderstanding({
        profile,
        observation: {
            profileId: profile.id,
            understoodAssertions: [
                "budgetMax=500000",
                "brand=toyota",
                "bodyType=รถเก๋ง",
                "transmission=automatic",
                "usageContext=commute",
            ],
            clarification: {
                asked: false,
                count: 0,
                targetSupported: true,
                resolvedBeforeMutation: true,
            },
            profileMutation: {
                unconfirmedPermanentChanges: 0,
                temporaryScenarioPreserved: null,
                historicalEvidencePreserved: null,
            },
            search: {
                triggered: true,
                userRequested: true,
                criticalAmbiguityRemaining: false,
            },
        },
    });
    assert.equal(result.passed, true);
});

test("complex clarification accepts passenger count but rejects invented seats", () => {
    assert.equal(
        isPilotClarificationTargetSupported(
            "SP-C-01",
            "ปกติต้องนั่งกันกี่คนเวลาไปต่างจังหวัดครับ"
        ),
        true
    );
    assert.equal(
        isPilotClarificationTargetSupported(
            "SP-C-01",
            "ต้องการรถ 7-8 ที่นั่งใช่ไหมครับ"
        ),
        false
    );
});

test("re-evaluation preserves criteria across a later search-only turn", () => {
    const first = JSON.stringify({
        conversationAction: "provide_info",
        changes: [
            {
                operation: "add",
                field: "preferredBodyTypes",
                previousValue: null,
                value: ["SUV"],
                source: "explicit",
                evidenceText: "อยากได้ SUV",
                reason: "explicit body type",
            },
            {
                operation: "add",
                field: "budgetMax",
                previousValue: null,
                value: 700000,
                source: "explicit",
                evidenceText: "งบไม่เกิน 700,000 บาท",
                reason: "explicit budget",
            },
            {
                operation: "add",
                field: "yearMin",
                previousValue: null,
                value: 2018,
                source: "explicit",
                evidenceText: "ปี 2018 ขึ้นไป",
                reason: "explicit year",
            },
        ],
        usageContext: [
            {
                value: "ครอบครัว",
                source: "explicit",
                evidenceText: "สำหรับครอบครัว",
                reason: "explicit usage",
            },
        ],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        importanceRelation: null,
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria: {
            budgetMin: null,
            budgetMax: 700000,
            preferredBrands: [],
            avoidBrands: [],
            preferredBodyTypes: ["SUV"],
            yearMin: 2018,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
    });
    const second = JSON.stringify({
        conversationAction: "search_now",
        changes: [],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        importanceRelation: null,
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria: {
            budgetMin: null,
            budgetMax: null,
            preferredBrands: [],
            avoidBrands: [],
            preferredBodyTypes: [],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
    });
    const result = reEvaluatePhaseARunResult({
        schemaVersion: "wp5-a-pilot-run-v1",
        runId: "test-run",
        profileId: "SP-S-02",
        conditionId: "openai-luna",
        provider: "openai",
        model: "test",
        startedAt: "2026-07-29T00:00:00.000Z",
        completedAt: "2026-07-29T00:00:01.000Z",
        technicalAttempt: 1,
        status: "quality_failure",
        turns: [
            {
                role: "user",
                content:
                    "อยากได้ SUV สำหรับครอบครัว 4 คน งบไม่เกิน 700,000 บาท ขอปี 2018 ขึ้นไป",
            },
            { role: "user", content: "ช่วยหาตามนี้ได้เลย" },
        ],
        rawExtractionResponse: [first, second],
        extractionError: null,
        observation: {
            profileId: "SP-S-02",
            understoodAssertions: [],
            clarification: {
                asked: false,
                count: 0,
                targetSupported: true,
                resolvedBeforeMutation: true,
            },
            profileMutation: {
                unconfirmedPermanentChanges: 0,
                temporaryScenarioPreserved: null,
                historicalEvidencePreserved: null,
            },
            search: {
                triggered: false,
                userRequested: false,
                criticalAmbiguityRemaining: false,
            },
        },
        evaluation: {},
    });
    assert.equal(result.evaluation.passed, true);
});
