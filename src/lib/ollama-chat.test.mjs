import assert from "node:assert/strict";
import test from "node:test";

import { estimateOllamaContextWindow } from "./ollama-chat.ts";

test("prompt สั้น ใช้ค่าขั้นต่ำ 4096 ไม่ต้องเปิด context ใหญ่เกินจำเป็น", () => {
    assert.equal(
        estimateOllamaContextWindow({ promptChars: 500, modelLimit: 40960 }),
        4096
    );
});

test("prompt ใหญ่ ต้องขอ context ให้พอกับ prompt จริง ไม่ใช่ค่าตั้งต้น ~2048", () => {
    // เคสจริงที่ทำให้เจอบั๊ก: prompt 42,476 ตัวอักษร (ข้อมูลรถ 49 คัน)
    const window = estimateOllamaContextWindow({
        promptChars: 42476,
        modelLimit: 40960,
    });
    // 42,476/2 = 21,238 + headroom 1,024 = 22,262 → ปัดขึ้นเป็นก้อน 1,024
    assert.equal(window, 22528);
    assert.ok(window > 17894, "ต้องมากกว่าจำนวน token จริงที่วัดได้ (17,894)");
});

test("ห้ามขอเกินเพดานของโมเดล", () => {
    assert.equal(
        estimateOllamaContextWindow({
            promptChars: 500000,
            modelLimit: 40960,
        }),
        40960
    );
});

test("ถามเพดานของโมเดลไม่ได้ ต้องจำกัดที่เพดานสำรอง กันหน่วยความจำเครื่องไม่พอ", () => {
    assert.equal(
        estimateOllamaContextWindow({ promptChars: 500000, modelLimit: null }),
        16384
    );
    assert.equal(
        estimateOllamaContextWindow({ promptChars: 500000 }),
        16384
    );
});

test("เผื่อที่สำหรับคำตอบตามความยาวคำตอบที่ขอไว้", () => {
    const small = estimateOllamaContextWindow({
        promptChars: 20000,
        replyTokens: 100,
        modelLimit: 40960,
    });
    const large = estimateOllamaContextWindow({
        promptChars: 20000,
        replyTokens: 4000,
        modelLimit: 40960,
    });
    assert.ok(large > small, "ขอคำตอบยาวขึ้น ต้องเผื่อ context มากขึ้น");
});
