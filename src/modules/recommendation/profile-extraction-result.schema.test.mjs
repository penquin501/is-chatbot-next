import assert from "node:assert/strict";
import test from "node:test";

import {
    ProfileExtractionValidationError,
    validateProfileExtractionProposal,
} from "./profile-extraction-result.schema.ts";

function baseProposal(overrides = {}) {
    return {
        conversationAction: "provide_info",
        changes: [],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        skippedQuestionKey: null,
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
        ...overrides,
    };
}

test("normalizes ranked AI weights and keeps exact evidence", () => {
    const message =
        "ต้องปลอดภัยเพราะรับส่งลูก ไม่อยากซ่อมบ่อย ส่วนประหยัดก็ดี";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            preferences: [
                {
                    factor: "safety",
                    rawWeight: 0.9,
                    importance: "primary",
                    source: "explicit",
                    evidenceText: "ต้องปลอดภัยเพราะรับส่งลูก",
                    reason: "ผู้ใช้ระบุเป็นเรื่องหลัก",
                },
                {
                    factor: "reliability",
                    rawWeight: 0.7,
                    importance: "high",
                    source: "explicit",
                    evidenceText: "ไม่อยากซ่อมบ่อย",
                    reason: "ผู้ใช้ระบุความกังวลโดยตรง",
                },
                {
                    factor: "fuel_economy",
                    rawWeight: 0.4,
                    importance: "secondary",
                    source: "explicit",
                    evidenceText: "ประหยัดก็ดี",
                    reason: "เป็นปัจจัยรอง",
                },
            ],
            importanceResolution: "ranked",
        })
    );

    assert.equal(result.rankingMode, "personalized");
    assert.deepEqual(
        result.preferences.map((item) => item.weight),
        [0.45, 0.35, 0.2]
    );
});

test("uses equal weights only for explicit indifference", () => {
    const message = "ทุกเรื่องสำคัญเท่ากัน";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            preferences: ["safety", "reliability", "fuel_economy"].map(
                (factor) => ({
                    factor,
                    rawWeight: null,
                    importance: "equal",
                    source: "explicit",
                    evidenceText: "ทุกเรื่องสำคัญเท่ากัน",
                    reason: "ผู้ใช้ระบุว่าเท่ากัน",
                })
            ),
            importanceResolution: "equal",
        })
    );

    assert.equal(result.rankingMode, "equal_weight");
    assert.ok(
        result.preferences.every(
            (item) => Math.abs((item.weight ?? 0) - 1 / 3) < 1e-12
        )
    );
});

test("keeps unresolved importance in comparison-only mode", () => {
    const message = "ความปลอดภัยก็ดี";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            preferences: [
                {
                    factor: "safety",
                    rawWeight: null,
                    importance: "unclear",
                    source: "explicit",
                    evidenceText: "ความปลอดภัยก็ดี",
                    reason: "ยังแยกความสำคัญไม่ได้",
                },
            ],
            importanceResolution: "unresolved",
        })
    );

    assert.equal(result.rankingMode, "comparison_only");
    assert.equal(result.preferences[0].weight, null);
});

test("downgrades an incomplete AI importance relation without inspecting wording", () => {
    const message = "ข้อความรูปแบบใดก็ได้";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            preferences: [
                {
                    factor: "mileage",
                    rawWeight: 0.2,
                    importance: "secondary",
                    source: "explicit",
                    evidenceText: message,
                    reason: "ปัจจัยที่ถูกลดความสำคัญ",
                },
            ],
            importanceResolution: "ranked",
            importanceRelation: {
                type: "relative",
                emphasizedFactors: [],
                deemphasizedFactors: ["mileage"],
                complete: false,
                evidenceText: message,
                reason: "ยังไม่มีปัจจัยที่สำคัญกว่า",
            },
        }),
        { requireImportanceRelation: true }
    );

    assert.equal(result.importanceResolution, "unresolved");
    assert.equal(result.rankingMode, "comparison_only");
    assert.equal(result.preferences[0].weight, null);
});

test("accepts a complete provider-neutral relative importance relation", () => {
    const message = "ข้อความจากผู้ใช้";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            preferences: [
                {
                    factor: "year",
                    rawWeight: 0.8,
                    importance: "primary",
                    source: "explicit",
                    evidenceText: message,
                    reason: "ปัจจัยหลัก",
                },
                {
                    factor: "mileage",
                    rawWeight: 0.2,
                    importance: "secondary",
                    source: "explicit",
                    evidenceText: message,
                    reason: "ปัจจัยรอง",
                },
            ],
            importanceResolution: "ranked",
            importanceRelation: {
                type: "relative",
                emphasizedFactors: ["year"],
                deemphasizedFactors: ["mileage"],
                complete: true,
                evidenceText: message,
                reason: "ระบุความสัมพันธ์ครบทั้งสองด้าน",
            },
        }),
        { requireImportanceRelation: true }
    );

    assert.equal(result.importanceResolution, "ranked");
    assert.equal(result.rankingMode, "personalized");
    assert.deepEqual(
        result.preferences.map((item) => item.weight),
        [0.8, 0.2]
    );
});

test("rejects ranked AI output that omits the semantic relation contract", () => {
    const message = "ข้อความจากผู้ใช้";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            preferences: [
                {
                    factor: "price",
                    rawWeight: 1,
                    importance: "primary",
                    source: "explicit",
                    evidenceText: message,
                    reason: "โมเดลส่งน้ำหนักแต่ไม่มี relation",
                },
            ],
            importanceResolution: "ranked",
        }),
        { requireImportanceRelation: true }
    );

    assert.equal(result.importanceResolution, "unresolved");
    assert.equal(result.rankingMode, "comparison_only");
});

test("rejects evidence that is not present in the user message", () => {
    assert.throws(
        () =>
            validateProfileExtractionProposal(
                "อยากได้รถครอบครัว",
                baseProposal({
                    concerns: [
                        {
                            value: "maintenance_cost",
                            source: "inferred",
                            evidenceText: "ไม่อยากซ่อมบ่อย",
                            reason: "unsupported",
                        },
                    ],
                })
            ),
        ProfileExtractionValidationError
    );
});

test("rejects forbidden extra fields from mocked AI output", () => {
    assert.throws(() =>
        validateProfileExtractionProposal(
            "อยู่กรุงเทพ",
            baseProposal({ location: "Bangkok" })
        )
    );
});

test("accepts remove, reject, skip, and search-now actions", () => {
    const remove = validateProfileExtractionProposal(
        "ไม่จำกัดปีแล้ว",
        baseProposal({
            changes: [
                {
                    operation: "remove",
                    field: "yearMin",
                    value: null,
                    source: "explicit",
                    evidenceText: "ไม่จำกัดปีแล้ว",
                    reason: "ผู้ใช้ยกเลิกเงื่อนไขปี",
                },
            ],
        })
    );
    const skipped = validateProfileExtractionProposal(
        "ข้ามไปก่อน",
        baseProposal({
            conversationAction: "skip",
            skippedQuestionKey: "budget",
        })
    );
    const searchNow = validateProfileExtractionProposal(
        "หาเลย",
        baseProposal({ conversationAction: "search_now" })
    );
    const rejected = validateProfileExtractionProposal(
        "ฉันไม่ได้ชอบ SUV",
        baseProposal({
            changes: [
                {
                    operation: "reject",
                    field: "preferredBodyTypes",
                    value: "mpv-suv",
                    source: "explicit",
                    evidenceText: "ฉันไม่ได้ชอบ SUV",
                    reason: "ผู้ใช้ปฏิเสธความเข้าใจเดิม",
                },
            ],
        })
    );

    assert.equal(remove.changes[0].operation, "remove");
    assert.equal(rejected.changes[0].operation, "reject");
    assert.equal(skipped.skippedQuestionKey, "budget");
    assert.equal(searchNow.conversationAction, "search_now");
});

test("accepts AI-first temporary scenario intent with normalized Thai number", () => {
    const message = "ถ้าลองเพิ่มงบเป็นเจ็ดแสนล่ะ";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            scenarioIntent: "start_or_update",
            changes: [
                {
                    operation: "update",
                    field: "budgetMax",
                    previousValue: 600000,
                    value: 700000,
                    source: "explicit",
                    evidenceText: "เพิ่มงบเป็นเจ็ดแสน",
                    reason: "ผู้ใช้ทดลองเพิ่มงบชั่วคราว",
                },
            ],
            legacyCriteria: {
                ...baseProposal().legacyCriteria,
                budgetMax: 700000,
            },
        })
    );

    assert.equal(result.scenarioIntent, "start_or_update");
    assert.equal(result.changes[0].value, 700000);
    assert.equal(result.clarification, null);
});

test("accepts an evidence-grounded clarification instead of guessing", () => {
    const message = "เพิ่มอีกหน่อยได้ไหม";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            scenarioIntent: "clarify_partial",
            clarification: {
                topic: "budget",
                evidenceText: "เพิ่มอีกหน่อย",
                reason: "ยังไม่ทราบจำนวนงบที่ต้องการเพิ่ม",
            },
        })
    );

    assert.equal(result.scenarioIntent, "clarify_partial");
    assert.equal(result.clarification.topic, "budget");
});

test("keeps legacy model output compatible with the new interpretation contract", () => {
    const result = validateProfileExtractionProposal(
        "หาเลย",
        baseProposal({ conversationAction: "search_now" })
    );

    assert.equal(result.scenarioIntent, "none");
    assert.equal(result.clarification, null);
});

test("requires explicit interpretation fields for untrusted model output", () => {
    assert.throws(
        () =>
            validateProfileExtractionProposal(
                "ลองเพิ่มงบ",
                baseProposal(),
                { requireInterpretationContract: true }
            ),
        ProfileExtractionValidationError
    );
});

test("accepts only an existing confirmed long-term preference", () => {
    const message = "ใช้เดินทางทุกวัน";
    const result = validateProfileExtractionProposal(
        message,
        baseProposal({
            longTermPreferenceAction: {
                action: "suggest",
                value: "รถที่ดูแลง่าย",
                evidenceText: "ใช้เดินทางทุกวัน",
                reason: "เกี่ยวข้องกับการใช้งานทุกวัน",
            },
        }),
        { allowedLongTermPreferences: ["รถที่ดูแลง่าย"] }
    );

    assert.equal(
        result.longTermPreferenceAction.value,
        "รถที่ดูแลง่าย"
    );
    assert.throws(
        () =>
            validateProfileExtractionProposal(
                message,
                baseProposal({
                    longTermPreferenceAction: {
                        action: "suggest",
                        value: "รถยุโรป",
                        evidenceText: "ใช้เดินทางทุกวัน",
                        reason: "invented",
                    },
                }),
                { allowedLongTermPreferences: ["รถที่ดูแลง่าย"] }
            ),
        ProfileExtractionValidationError
    );
});
