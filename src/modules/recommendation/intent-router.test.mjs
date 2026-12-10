import assert from "node:assert/strict";
import test from "node:test";

import {
    isExplicitRestartCancellation,
    isExplicitRestartConfirmation,
    isExplicitRestartRequest,
    resolveChatIntent,
} from "./intent-router.ts";

test("recognizes explicit reset language", () => {
    assert.equal(isExplicitRestartRequest("ไม่เอาแบบเดิมแล้ว เริ่มหาใหม่"), true);
    assert.equal(isExplicitRestartRequest("ไม่เอารถแบบเดิมแล้ว"), true);
    assert.equal(isExplicitRestartRequest("เริ่มใหม่ทั้งหมด ขอรถกระบะ"), true);
});

test("does not treat ordinary criteria updates as reset", () => {
    assert.equal(isExplicitRestartRequest("ขอเปลี่ยนงบเป็น 700,000 บาท"), false);
    assert.equal(isExplicitRestartRequest("อยากได้รถ SUV เพิ่มด้วย"), false);
});

test("recognizes short restart confirmation answers deterministically", () => {
    assert.equal(isExplicitRestartConfirmation("ใช่ครับ"), true);
    assert.equal(isExplicitRestartConfirmation("ตกลง"), true);
    assert.equal(isExplicitRestartCancellation("ไม่ใช่ค่ะ"), true);
    assert.equal(isExplicitRestartCancellation("ยกเลิก"), true);
});

test("uses one final intent boundary for reset requests", () => {
    const message = "ไม่เอาแบบเดิมแล้ว เริ่มหาใหม่ อยากได้รถกระบะ";

    assert.equal(
        resolveChatIntent({
            classifiedIntent: "in_scope",
            message,
            hasExistingRecommendationCycle: true,
            hasPendingRestart: false,
        }),
        "reset"
    );
    assert.equal(
        resolveChatIntent({
            classifiedIntent: "reset",
            message,
            hasExistingRecommendationCycle: false,
            hasPendingRestart: false,
        }),
        "in_scope"
    );
});

test("prioritizes pending restart answers over classifier output", () => {
    assert.equal(
        resolveChatIntent({
            classifiedIntent: "in_scope",
            message: "ยืนยัน",
            hasExistingRecommendationCycle: true,
            hasPendingRestart: true,
        }),
        "restart_confirm"
    );
    assert.equal(
        resolveChatIntent({
            classifiedIntent: "reset",
            message: "ใช้แบบเดิม",
            hasExistingRecommendationCycle: true,
            hasPendingRestart: true,
        }),
        "restart_cancel"
    );
});

test("keeps ordinary criteria updates in scope", () => {
    assert.equal(
        resolveChatIntent({
            classifiedIntent: "in_scope",
            message: "เปลี่ยนงบเป็น 700,000 บาท",
            hasExistingRecommendationCycle: true,
            hasPendingRestart: false,
        }),
        "in_scope"
    );
});
