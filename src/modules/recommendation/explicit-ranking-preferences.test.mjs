import assert from "node:assert/strict";
import test from "node:test";

import {
    buildEqualPriceMileagePreferenceProposal,
    isExplicitEqualPriceMileagePreference,
    recoverExplicitRankingPreferences,
} from "./explicit-ranking-preferences.ts";
import { validateProfileExtractionProposal } from "./profile-extraction-result.schema.ts";

function proposal(overrides = {}) {
    return {
        conversationAction: "provide_info",
        changes: [],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria: {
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
        ...overrides,
    };
}

test("recovers price and mileage as equal preferences from a clear statement", () => {
    const message =
        "กำลังหารถใช้ไปทำงาน งบไม่เกิน 600,000 บาท ชอบ Honda sedan ราคาและเลขไมล์สำคัญ";
    const result = recoverExplicitRankingPreferences(
        message,
        proposal({
            concerns: [
                {
                    value: "ราคาและเลขไมล์สำคัญ",
                    source: "explicit",
                    evidenceText: "ราคาและเลขไมล์สำคัญ",
                    reason: "misclassified by model",
                },
            ],
        })
    );

    assert.equal(result.importanceResolution, "equal");
    assert.deepEqual(
        result.preferences.map((item) => item.factor),
        ["price", "mileage"]
    );
    assert.ok(result.preferences.every((item) => item.rawWeight === null));
    assert.ok(result.preferences.every((item) => item.evidenceText === message));
    assert.deepEqual(result.concerns, []);

    const validated = validateProfileExtractionProposal(message, result);
    assert.equal(validated.rankingMode, "equal_weight");
    assert.deepEqual(
        validated.preferences.map((item) => item.weight),
        [0.5, 0.5]
    );
});

test("builds an AI-free proposal for an action-only equal preference message", () => {
    const message = "ราคาและเลขไมล์สำคัญเท่ากันครับ";
    assert.equal(isExplicitEqualPriceMileagePreference(message), true);

    const deterministic = buildEqualPriceMileagePreferenceProposal(message, {
        budgetMin: null,
        budgetMax: 600000,
        preferredBrands: ["honda"],
        avoidBrands: [],
        preferredBodyTypes: ["sedan"],
        yearMin: null,
        yearMax: null,
        transmission: null,
        maxMileage: null,
    });
    const validated = validateProfileExtractionProposal(
        message,
        deterministic
    );

    assert.deepEqual(validated.usageContext, []);
    assert.deepEqual(validated.concerns, []);
    assert.equal(validated.rankingMode, "equal_weight");
    assert.deepEqual(
        validated.preferences.map((item) => item.weight),
        [0.5, 0.5]
    );
    assert.equal(validated.legacyCriteria.budgetMax, 600000);
});

test("does not manufacture a numeric ratio for explicit relative priorities", () => {
    const ranked = proposal({
        preferences: [
            {
                factor: "price",
                rawWeight: 0.8,
                importance: "primary",
                source: "explicit",
                evidenceText: "ราคาเป็นหลัก",
                reason: "ผู้ใช้ระบุเป็นปัจจัยหลัก",
            },
            {
                factor: "mileage",
                rawWeight: 0.4,
                importance: "secondary",
                source: "explicit",
                evidenceText: "เลขไมล์รองลงมา",
                reason: "ผู้ใช้ระบุเป็นปัจจัยรอง",
            },
        ],
        importanceResolution: "ranked",
    });

    assert.equal(
        recoverExplicitRankingPreferences(
            "ราคาเป็นหลัก เลขไมล์รองลงมา",
            ranked
        ),
        ranked
    );
});

test("keeps an explicit all-equal model result unchanged", () => {
    const equal = proposal({
        preferences: [
            {
                factor: "price",
                rawWeight: null,
                importance: "equal",
                source: "explicit",
                evidenceText: "ทุกอย่างสำคัญเท่ากัน",
                reason: "ผู้ใช้ระบุว่าเท่ากัน",
            },
        ],
        importanceResolution: "equal",
    });

    assert.equal(
        recoverExplicitRankingPreferences("ทุกอย่างสำคัญเท่ากัน", equal),
        equal
    );
});

test("does not turn an ordinary concern or negation into ranking weights", () => {
    const ordinary = proposal({
        concerns: [
            {
                value: "กลัวค่าซ่อมแพง",
                source: "explicit",
                evidenceText: "กลัวค่าซ่อมแพง",
                reason: "เป็นความกังวล",
            },
        ],
    });

    assert.equal(
        recoverExplicitRankingPreferences("กลัวค่าซ่อมแพง", ordinary),
        ordinary
    );
    assert.equal(
        recoverExplicitRankingPreferences(
            "ราคาและเลขไมล์ไม่สำคัญ",
            ordinary
        ),
        ordinary
    );
});
