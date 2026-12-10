import assert from "node:assert/strict";
import test from "node:test";

import { recoverExplicitCoreCriteria } from "./explicit-core-criteria.ts";
import { recoverExplicitRankingPreferences } from "./explicit-ranking-preferences.ts";
import { isExplicitSearchWithCurrentProfile } from "./explicit-search-action.ts";
import { SUMMARY_CONFIRM_SEARCH_MESSAGE } from "../../constants/chat-messages.ts";
import { validateProfileExtractionProposal } from "./profile-extraction-result.schema.ts";
import { sanitizeModelProposal } from "./profile-extraction-sanitizer.ts";
import { runProfileExtractionWithRetry } from "./profile-extraction-retry.ts";

function modelProposal(overrides = {}) {
    return {
        conversationAction: "provide_info",
        scenarioIntent: "start_or_update",
        clarification: null,
        changes: [
            {
                operation: "update",
                field: "budgetMax",
                previousValue: 600000,
                value: 700000,
                source: "explicit",
                evidenceText: "เพิ่มงบเป็นเจ็ดแสน",
                reason: "เป็นเงื่อนไขที่ผู้ใช้ต้องการทดลอง",
            },
        ],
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
            budgetMax: 700000,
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

test("recognizes only clear action-only searches using current profile", () => {
    assert.equal(
        isExplicitSearchWithCurrentProfile("ใช้ข้อมูลที่มีหาให้เลย"),
        true
    );
    assert.equal(isExplicitSearchWithCurrentProfile("หาเลยครับ"), true);
    assert.equal(isExplicitSearchWithCurrentProfile("ค้นหาเลยค่ะ!"), true);
    assert.equal(
        isExplicitSearchWithCurrentProfile(
            "รถที่จองไว้ยังเก็บไว้นะ แต่อยากดูตัวเลือกใกล้เคียงเพิ่ม"
        ),
        true
    );
    assert.equal(
        isExplicitSearchWithCurrentProfile(
            "ช่วยค้นหารถในข้อมูลที่มีเลยได้ไหม"
        ),
        true
    );
    assert.equal(
        isExplicitSearchWithCurrentProfile("ค้นหาจากเงื่อนไขเดิมให้หน่อย"),
        true
    );
    // ข้อความที่ปุ่ม "ยืนยัน" บนการ์ดสรุปส่งจริง — ผูกกับค่าคงที่ ไม่ใช่ตัวอักษรตายตัว
    // เพื่อให้แก้ข้อความปุ่มแล้วเทสต์ฟ้องทันทีถ้าตัวตรวจจับไม่รู้จักข้อความใหม่
    assert.equal(
        isExplicitSearchWithCurrentProfile(SUMMARY_CONFIRM_SEARCH_MESSAGE),
        true
    );
    // ข้อความรุ่นเก่าที่ลงท้ายด้วยคำระบุเพศ ยังต้องจับได้ เพราะมีอยู่ในประวัติแชทเดิม
    assert.equal(
        isExplicitSearchWithCurrentProfile(
            "ค้นหารถตามความต้องการนี้ได้เลยครับ"
        ),
        true
    );
    // ห้ามให้ข้อความของปุ่มมีคำระบุเพศผู้พูด (ระบบไม่รู้เพศผู้ใช้)
    assert.doesNotMatch(SUMMARY_CONFIRM_SEARCH_MESSAGE, /ครับ|ค่ะ|คะ/);
    assert.equal(
        isExplicitSearchWithCurrentProfile("ช่วยหารถตามนี้ให้หน่อย"),
        true
    );
    assert.equal(
        isExplicitSearchWithCurrentProfile("ค้นหาตามเงื่อนไขดังกล่าว"),
        true
    );
    assert.equal(
        isExplicitSearchWithCurrentProfile("งบ 500,000 บาท หาเลย"),
        false
    );
    assert.equal(isExplicitSearchWithCurrentProfile("ไม่ต้องหาให้เลย"), false);
    assert.equal(
        isExplicitSearchWithCurrentProfile("ยังไม่ค้นหาจากข้อมูลเดิม"),
        false
    );
    assert.equal(isExplicitSearchWithCurrentProfile("อยากดูรถแบบอื่น"), false);
});

test("drops malformed model items and recovers explicit Toyota search criteria", () => {
    const message =
        "กำลังหารถใช้ไปทำงาน งบไม่เกิน 600,000 บาท ชอบ Toyota sedan ราคาและเลขไมล์สำคัญเท่ากันครับ";
    const malformedModelOutput = {
        conversationAction: "provide_info",
        changes: [
            {
                operation: "add",
                field: "usageContext",
                previousValue: null,
                value: ["commuting"],
                source: "explicit",
                evidenceText: "ใช้ไปทำงาน",
                reason: "ใช้เดินทางไปทำงาน",
            },
            {
                operation: "add",
                field: "concerns",
                previousValue: null,
                value: ["fuel_economy"],
                source: "inferred",
                evidenceText: "ต้องการรถประหยัดน้ำมัน",
                reason: "โมเดลอนุมานเกินข้อความ",
            },
            {
                operation: "add",
                field: "preferences",
                previousValue: null,
                value: ["price", "mileage"],
                source: "explicit",
                evidenceText: "ราคาและเลขไมล์สำคัญเท่ากัน",
                reason: "ให้ความสำคัญเท่ากัน",
                importanceResolution: "equal",
            },
        ],
        usageContext: [
            {
                value: "commuting",
                source: "inferred",
                evidenceText: "เดินทางไปทำงานทุกวัน",
                reason: "ไม่ใช่ข้อความตรงจากผู้ใช้",
            },
        ],
        concerns: [],
        mustHave: [],
        preferences: [],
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
    };

    const proposal = validateProfileExtractionProposal(
        message,
        recoverExplicitRankingPreferences(
            message,
            recoverExplicitCoreCriteria(
                message,
                sanitizeModelProposal(message, malformedModelOutput)
            )
        )
    );

    assert.equal(proposal.skippedQuestionKey, null);
    assert.equal(proposal.importanceResolution, "equal");
    assert.equal(proposal.rankingMode, "equal_weight");
    assert.deepEqual(proposal.legacyCriteria.preferredBrands, ["toyota"]);
    assert.deepEqual(proposal.legacyCriteria.preferredBodyTypes, ["sedan"]);
    assert.equal(proposal.legacyCriteria.budgetMax, 600000);
    assert.equal(proposal.usageContext.length, 0);
    assert.equal(
        proposal.changes.some((change) => "importanceResolution" in change),
        false
    );
});

test("drops model facts whose evidence is absent from the user message", () => {
    const message = "อยากได้รถครอบครัว";
    const sanitized = sanitizeModelProposal(message, {
        conversationAction: "provide_info",
        changes: [],
        usageContext: [
            {
                value: "daily_commute",
                source: "inferred",
                evidenceText: "ขับไปทำงานทุกวัน",
                reason: "unsupported",
            },
        ],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        skippedQuestionKey: null,
        legacyCriteria: {},
    });
    const proposal = validateProfileExtractionProposal(message, sanitized);

    assert.deepEqual(proposal.usageContext, []);
});

test("preserves the model scenario contract through sanitization", () => {
    const message = "ถ้าลองเพิ่มงบเป็นเจ็ดแสน";
    const sanitized = sanitizeModelProposal(message, modelProposal());
    const proposal = validateProfileExtractionProposal(message, sanitized, {
        requireInterpretationContract: true,
    });

    assert.equal(proposal.scenarioIntent, "start_or_update");
    assert.equal(proposal.clarification, null);
});

test("retries once when the model omits the interpretation contract", async () => {
    const responses = [
        modelProposal({ scenarioIntent: undefined, clarification: undefined }),
        modelProposal(),
    ];
    let calls = 0;
    const result = await runProfileExtractionWithRetry({
        attempt: async () => {
            const response = responses[calls];
            calls += 1;
            const sanitized = sanitizeModelProposal(
                "ถ้าลองเพิ่มงบเป็นเจ็ดแสน",
                response
            );
            return validateProfileExtractionProposal(
                "ถ้าลองเพิ่มงบเป็นเจ็ดแสน",
                sanitized,
                { requireInterpretationContract: true }
            );
        },
        fallback: () => {
            throw new Error("fallback must not run");
        },
    });

    assert.equal(calls, 2);
    assert.equal(result.scenarioIntent, "start_or_update");
    assert.equal(result.legacyCriteria.budgetMax, 700000);
});

test("fails safe without profile changes after two invalid model outputs", async () => {
    let calls = 0;
    const invalid = modelProposal({
        scenarioIntent: undefined,
        clarification: undefined,
    });
    const result = await runProfileExtractionWithRetry({
        attempt: async () => {
            calls += 1;
            const sanitized = sanitizeModelProposal(
                "ถ้าลองเพิ่มงบเป็นเจ็ดแสน",
                invalid
            );
            return validateProfileExtractionProposal(
                "ถ้าลองเพิ่มงบเป็นเจ็ดแสน",
                sanitized,
                { requireInterpretationContract: true }
            );
        },
        fallback: () =>
            validateProfileExtractionProposal(
                "ถ้าลองเพิ่มงบเป็นเจ็ดแสน",
                modelProposal({
                    conversationAction: "no_change",
                    scenarioIntent: "clarify_partial",
                    clarification: {
                        topic: "scenario_action",
                        evidenceText: "ถ้าลองเพิ่มงบเป็นเจ็ดแสน",
                        reason: "ผลตีความไม่ครบ",
                    },
                    changes: [],
                    legacyCriteria: {
                        ...modelProposal().legacyCriteria,
                        budgetMax: null,
                    },
                })
            ),
    });

    assert.equal(calls, 2);
    assert.equal(result.scenarioIntent, "clarify_partial");
    assert.equal(result.changes.length, 0);
    assert.equal(result.legacyCriteria.budgetMax, null);
    assert.equal(result.clarification.topic, "scenario_action");
});
