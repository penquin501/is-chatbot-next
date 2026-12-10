import assert from "node:assert/strict";
import test from "node:test";

import { sanitizeModelProposal } from "./profile-extraction-sanitizer.ts";

/**
 * Regression tests derived from real session ccd95ec5-4c7a-4edd-9cba-2889a39a3f92
 * (1 Aug 2026). The extractor wrote brand "datsun" into the profile as an
 * `explicit` user statement, quoting a message that never mentions Datsun.
 *
 * `hasExactEvidence` only proves the quoted sentence exists in the user message.
 * Nothing proves the extracted VALUE is supported by that sentence, so a model
 * may quote any real sentence and attach any value to it.
 */

function brandChange({ value, evidenceText, source = "explicit" }) {
    return {
        operation: "update",
        field: "preferredBrands",
        previousValue: ["nissan"],
        value,
        source,
        evidenceText,
        reason: "test fixture",
    };
}

function changesOf(result) {
    return result.changes ?? [];
}

test("ค่าที่ผู้ใช้พูดจริง ต้องผ่านเข้ามาเป็น explicit ได้", () => {
    const message = "อยากได้รถ nissan งบประมาณ ไม่เกิน 400000 พอจะมีแนะนำไหม";
    const result = sanitizeModelProposal(message, {
        changes: [
            brandChange({ value: ["nissan"], evidenceText: "อยากได้รถ nissan" }),
        ],
    });

    const changes = changesOf(result);
    const preferredBrandChange = changes.find(
        (change) => change.field === "preferredBrands"
    );
    assert.ok(preferredBrandChange, "ค่าที่มีหลักฐานรองรับต้องไม่ถูกตัดทิ้ง");
    assert.equal(preferredBrandChange.source, "explicit");
});

test("recovers search action when a returning user asks for nearby options", () => {
    const result = sanitizeModelProposal(
        "รถที่จองไว้ยังเก็บไว้นะ แต่อยากดูตัวเลือกใกล้เคียงเพิ่ม",
        { conversationAction: "provide_info" }
    );

    assert.equal(result.conversationAction, "search_now");
});

test("ตีความคำขอให้ดูจากข้อมูลที่มีเป็นการค้นหาก่อนถามข้อมูลเพิ่ม", () => {
    const result = sanitizeModelProposal(
        "ยังไม่อยากระบุตอนนี้ ช่วยดูจากข้อมูลที่มีก่อน",
        { conversationAction: "provide_info" }
    );

    assert.equal(result.conversationAction, "search_now");
});

test("ตรวจยี่ห้อแบบไม่สนตัวพิมพ์เล็กใหญ่", () => {
    const message = "สนใจรถ TOYOTA";
    const result = sanitizeModelProposal(message, {
        changes: [
            brandChange({ value: ["toyota"], evidenceText: "รถ TOYOTA" }),
        ],
    });

    assert.deepEqual(changesOf(result)[0]?.value, ["toyota"]);
});

test("ชื่อยี่ห้อภาษาไทยที่อยู่ในหลักฐานต้องผ่านได้", () => {
    const message = "สนใจรถ โตโยต้า";
    const result = sanitizeModelProposal(message, {
        changes: [
            brandChange({ value: ["โตโยต้า"], evidenceText: "รถ โตโยต้า" }),
        ],
    });

    assert.deepEqual(changesOf(result)[0]?.value, ["โตโยต้า"]);
});

test("ยี่ห้อที่ AI ระบุว่าไม่ต้องการต้องถูกลบจากรายการสนใจใน turn เดียวกัน", () => {
    const message = "ไม่เอา Toyota แล้ว";
    const result = sanitizeModelProposal(message, {
        changes: [
            {
                operation: "add",
                field: "avoidBrands",
                previousValue: null,
                value: ["Toyota"],
                source: "explicit",
                evidenceText: message,
                reason: "ผู้ใช้ปฏิเสธยี่ห้อเดิม",
            },
        ],
        legacyCriteria: {
            preferredBrands: [],
            avoidBrands: ["Toyota"],
        },
    });

    assert.deepEqual(
        result.changes.map(({ operation, field, value }) => ({
            operation,
            field,
            value,
        })),
        [
            {
                operation: "remove",
                field: "preferredBrands",
                value: ["Toyota"],
            },
            {
                operation: "add",
                field: "avoidBrands",
                value: ["Toyota"],
            },
        ]
    );
});

test("ยี่ห้อที่กลับมาสนใจต้องถูกลบจากรายการไม่ต้องการใน turn เดียวกัน", () => {
    const message = "กลับมาสนใจ Honda";
    const result = sanitizeModelProposal(message, {
        changes: [
            {
                operation: "add",
                field: "preferredBrands",
                previousValue: null,
                value: "Honda",
                source: "explicit",
                evidenceText: message,
                reason: "ผู้ใช้ระบุว่าสนใจยี่ห้อนี้",
            },
        ],
    });

    assert.deepEqual(
        result.changes.map(({ operation, field, value }) => ({
            operation,
            field,
            value,
        })),
        [
            {
                operation: "remove",
                field: "avoidBrands",
                value: "Honda",
            },
            {
                operation: "add",
                field: "preferredBrands",
                value: "Honda",
            },
        ]
    );
});

test("กรองเฉพาะยี่ห้อที่ไม่มีในหลักฐานออกจากรายการ", () => {
    const message = "อยากได้รถ nissan";
    const result = sanitizeModelProposal(message, {
        changes: [
            brandChange({
                value: ["nissan", "datsun"],
                evidenceText: "รถ nissan",
            }),
        ],
        legacyCriteria: {
            preferredBrands: ["nissan", "datsun"],
        },
    });

    assert.deepEqual(changesOf(result)[0]?.value, ["nissan"]);
    assert.deepEqual(result.legacyCriteria.preferredBrands, ["nissan"]);
});

test("ข้อความอ้างอิงที่ไม่มีอยู่ในข้อความผู้ใช้ ต้องถูกตัดทิ้ง", () => {
    const message = "อยากได้รถ nissan";
    const result = sanitizeModelProposal(message, {
        changes: [
            brandChange({
                value: ["toyota"],
                evidenceText: "ผมชอบ toyota มากเลยครับ",
            }),
        ],
    });

    assert.deepEqual(changesOf(result), [], "หลักฐานที่กุขึ้นต้องไม่ผ่าน");
});

test("ยี่ห้อที่ไม่ปรากฏในข้อความอ้างอิง ต้องไม่ถูกรับเป็น explicit", () => {
    // เคสจริงจาก session ccd95ec5 — ผู้ใช้ไม่เคยพูดถึง Datsun เลยตลอดบทสนทนา
    const message = "งั้นแนะนำเฉพาะรุ่น Almera ได้ไหม";
    const result = sanitizeModelProposal(message, {
        changes: [
            brandChange({
                value: ["nissan", "datsun"],
                evidenceText: "งั้นแนะนำเฉพาะรุ่น Almera ได้ไหม",
            }),
        ],
    });

    const explicitBrandValues = changesOf(result)
        .filter(
            (change) =>
                change.field === "preferredBrands" &&
                change.source === "explicit"
        )
        .flatMap((change) =>
            Array.isArray(change.value) ? change.value : [change.value]
        )
        .map((value) => String(value).toLocaleLowerCase("th-TH"));

    assert.ok(
        !explicitBrandValues.includes("datsun"),
        "ยี่ห้อที่ไม่มีในข้อความอ้างอิง ต้องถูกตัดทิ้งหรือลดสถานะเป็น inferred ไม่ใช่บันทึกว่าผู้ใช้บอกเอง"
    );
    assert.deepEqual(
        result.legacyCriteria.preferredBrands,
        [],
        "legacy criteria ต้องไม่พายี่ห้อที่ไม่มีหลักฐานกลับเข้า profile"
    );
});
