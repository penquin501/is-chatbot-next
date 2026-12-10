import assert from "node:assert/strict";
import test from "node:test";

import {
    readStoredMessageContent,
    readStoredMessageRole,
} from "./chat-message-history.ts";

test("reads both user and AI content from the LangChain message format", () => {
    assert.equal(
        readStoredMessageContent({
            type: "human",
            data: { content: "กำลังหารถใช้ไปทำงาน" },
        }),
        "กำลังหารถใช้ไปทำงาน"
    );
    assert.equal(
        readStoredMessageContent({
            type: "ai",
            data: { content: "เข้าใจครับ" },
        }),
        "เข้าใจครับ"
    );
});

test("keeps legacy top-level message formats readable", () => {
    assert.equal(
        readStoredMessageContent({ content: "ข้อความเดิม" }),
        "ข้อความเดิม"
    );
    assert.equal(
        readStoredMessageContent({ text: "ข้อความแบบ text" }),
        "ข้อความแบบ text"
    );
});

test("maps both LangChain and legacy roles to the correct chat side", () => {
    assert.equal(readStoredMessageRole("human"), "user");
    assert.equal(readStoredMessageRole("user"), "user");
    assert.equal(readStoredMessageRole("ai"), "assistant");
    assert.equal(readStoredMessageRole("assistant"), "assistant");
});

test("returns an empty string for malformed stored messages", () => {
    assert.equal(readStoredMessageContent(null), "");
    assert.equal(readStoredMessageContent({ data: { content: 123 } }), "");
});
