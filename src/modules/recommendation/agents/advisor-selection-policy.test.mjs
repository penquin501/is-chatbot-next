import assert from "node:assert/strict";
import test from "node:test";

import {
    applyAdvisorSelectionDecision,
    selectAdvisorPolicy,
    validateAdvisorSelectionDecision,
} from "./advisor-selection-policy.ts";

const fresh = {
    offerStatus: "not_offered",
    offeredSpecialists: [],
    offeredAt: null,
    offerMessageId: null,
    resolvedAt: null,
};

function output(overrides = {}) {
    return {
        action: "none",
        mode: "single",
        specialists: [],
        source: "none",
        offerResponse: "none",
        reason: "normal conversation",
        ...overrides,
    };
}

test("ปุ่มขอคำแนะนำใต้ผลรถ ต้องเรียกผู้เชี่ยวชาญครบ 4 ด้าน โดยไม่พึ่งโมเดล", async () => {
    const { ADVISOR_REQUEST_MESSAGE } = await import(
        "../../../constants/chat-messages.ts"
    );
    const decision = await selectAdvisorPolicy({
        message: ADVISOR_REQUEST_MESSAGE,
        routingState: fresh,
        // ไม่ส่ง model mock: ถ้าตัวตรวจแบบตายตัวไม่จับ จะพยายามเรียกโมเดลจริงแล้วล้มเหลว
    });

    assert.equal(decision.action, "invoke");
    assert.equal(decision.mode, "full_multi");
    assert.equal(decision.specialists.length, 4);
    assert.equal(decision.source, "explicit_user");
});

test("ขอผู้เชี่ยวชาญตรงๆ โดยไม่บอกขอบเขต ต้องเรียกให้ครบทุกด้าน", async () => {
    const decision = await selectAdvisorPolicy({
        message: "ฉันอยากได้คำแนะนำจากผู้เชี่ยวชาญ",
        routingState: fresh,
    });

    assert.equal(decision.action, "invoke");
    assert.equal(decision.mode, "full_multi");
    assert.equal(decision.reason, "explicit_advisor_request");
});

test("ขอเจาะด้านเดียว ต้องเรียกเฉพาะด้านนั้น", async () => {
    const price = await selectAdvisorPolicy({
        message: "ช่วยประเมินราคาคันนี้ให้หน่อย",
        routingState: fresh,
    });
    assert.equal(price.action, "invoke");
    assert.deepEqual(price.specialists, ["valuation"]);

    const condition = await selectAdvisorPolicy({
        message: "ขอผู้เชี่ยวชาญดูสภาพรถกับเอกสารให้หน่อย",
        routingState: fresh,
    });
    assert.equal(condition.mode, "conditional_multi");
    assert.deepEqual(condition.specialists, ["mechanic", "document_risk"]);
});

test("ปฏิเสธผู้เชี่ยวชาญชัดเจน ต้องไม่เรียก", async () => {
    const decision = await selectAdvisorPolicy({
        message: "ไม่ต้องผู้เชี่ยวชาญ ขอดูรถต่อเลย",
        routingState: fresh,
        dependencies: {
            model: {
                async invoke() {
                    return { content: JSON.stringify(output()) };
                },
            },
        },
    });

    assert.equal(decision.action, "none");
});

test("explicit single-domain request invokes only that specialist", async () => {
    const decision = await selectAdvisorPolicy({
        message: "อยากให้ช่างช่วยดูคันนี้",
        routingState: fresh,
        dependencies: {
            model: {
                async invoke() {
                    return {
                        content: JSON.stringify(
                            output({
                                action: "invoke",
                                mode: "conditional_multi",
                                specialists: ["mechanic"],
                                source: "explicit_user",
                            })
                        ),
                    };
                },
            },
        },
    });
    assert.equal(decision.action, "invoke");
    assert.deepEqual(decision.specialists, ["mechanic"]);
});

test("explicit complete overview invokes all four specialists", async () => {
    const decision = await selectAdvisorPolicy({
        message: "ขอผู้เชี่ยวชาญช่วยวิเคราะห์รถชุดนี้ให้ครบทุกด้าน",
        routingState: fresh,
        dependencies: {
            model: {
                async invoke() {
                    return {
                        content: JSON.stringify(
                            output({
                                action: "invoke",
                                mode: "full_multi",
                                specialists: [
                                    "mechanic",
                                    "valuation",
                                    "document_risk",
                                    "usage",
                                ],
                                source: "explicit_user",
                            })
                        ),
                    };
                },
            },
        },
    });
    assert.equal(decision.mode, "full_multi");
    assert.equal(decision.specialists.length, 4);
});

test("complete-overview semantic guard overrides a model false negative", async () => {
    let modelCalled = false;
    const decision = await selectAdvisorPolicy({
        message: "วิเคราะห์ให้ครบทุกด้าน",
        routingState: fresh,
        dependencies: {
            model: {
                async invoke() {
                    modelCalled = true;
                    return { content: JSON.stringify(output()) };
                },
            },
        },
    });
    assert.equal(modelCalled, false);
    assert.equal(decision.action, "invoke");
    assert.equal(decision.mode, "full_multi");
    assert.deepEqual(decision.specialists, [
        "mechanic",
        "valuation",
        "document_risk",
        "usage",
    ]);
});

test("complete-overview guard understands equivalent wording but ignores normal search", async () => {
    const complete = await selectAdvisorPolicy({
        message: "ช่วยดูรถชุดนี้ให้ครบทุกมุมหน่อย",
        routingState: fresh,
    });
    assert.equal(complete.mode, "full_multi");
    assert.equal(complete.specialists.length, 4);

    const normal = await selectAdvisorPolicy({
        message: "ช่วยหารถที่มีอุปกรณ์ครบทุกด้าน",
        routingState: fresh,
        dependencies: {
            model: {
                async invoke() {
                    return { content: JSON.stringify(output()) };
                },
            },
        },
    });
    assert.equal(normal.action, "none");
});

test("complexity detected by the system can only offer once", () => {
    const decision = validateAdvisorSelectionDecision({
        input: output({
            action: "offer",
            mode: "conditional_multi",
            specialists: ["mechanic", "valuation"],
            source: "system_complexity",
        }),
        routingState: fresh,
    });
    assert.equal(decision.action, "offer");

    const declined = validateAdvisorSelectionDecision({
        input: output({
            action: "offer",
            mode: "conditional_multi",
            specialists: ["mechanic", "valuation"],
            source: "system_complexity",
        }),
        routingState: { ...fresh, offerStatus: "declined" },
    });
    assert.equal(declined.action, "none");

    const accepted = validateAdvisorSelectionDecision({
        input: output({
            action: "offer",
            mode: "conditional_multi",
            specialists: ["mechanic"],
            source: "system_complexity",
        }),
        routingState: { ...fresh, offerStatus: "accepted" },
    });
    assert.equal(accepted.action, "none");
});

test("accepting a pending offer reuses the offered specialists", () => {
    const state = {
        ...fresh,
        offerStatus: "offered",
        offeredSpecialists: ["mechanic", "document_risk"],
    };
    const decision = validateAdvisorSelectionDecision({
        input: output({
            action: "invoke",
            mode: "conditional_multi",
            specialists: [],
            source: "offer_acceptance",
            offerResponse: "accept",
        }),
        routingState: state,
    });
    assert.deepEqual(decision.specialists, [
        "mechanic",
        "document_risk",
    ]);
    assert.equal(
        applyAdvisorSelectionDecision({
            state,
            decision,
            messageId: "m2",
            now: "2026-07-28T10:00:00.000Z",
        }).offerStatus,
        "accepted"
    );
});

test("an unrelated answer skips a pending offer and prevents repetition", () => {
    const state = {
        ...fresh,
        offerStatus: "offered",
        offeredSpecialists: ["mechanic"],
    };
    const decision = validateAdvisorSelectionDecision({
        input: output({ offerResponse: "not_answer" }),
        routingState: state,
    });
    const next = applyAdvisorSelectionDecision({
        state,
        decision,
        messageId: "m2",
        now: "2026-07-28T10:00:00.000Z",
    });
    assert.equal(next.offerStatus, "skipped");
});

test("invalid or unsafe model output falls back to no specialist", () => {
    const invalid = validateAdvisorSelectionDecision({
        input: { action: "invoke", specialists: ["mechanic"] },
        routingState: fresh,
    });
    assert.equal(invalid.action, "none");

    const automaticInvoke = validateAdvisorSelectionDecision({
        input: output({
            action: "invoke",
            mode: "conditional_multi",
            specialists: ["mechanic"],
            source: "system_complexity",
        }),
        routingState: fresh,
    });
    assert.equal(automaticInvoke.action, "none");
});
