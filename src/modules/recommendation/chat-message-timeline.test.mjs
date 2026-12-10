import assert from "node:assert/strict";
import test from "node:test";

import { mergeChatMessageTimeline } from "./chat-message-timeline.ts";

function message(id, role, text, createdAt) {
    return {
        id,
        role,
        parts: [{ type: "text", text }],
        createdAt,
    };
}

test("removes only the persisted suffix duplicated at the start of live state", () => {
    const loaded = [
        message("history-user-1", "user", "ข้อความเดิม"),
        message("history-ai-1", "assistant", "คำตอบแรก"),
    ];
    const live = [
        message("temp-user-1", "user", "ข้อความเดิม"),
        message("temp-ai-1", "assistant", "คำตอบแรก"),
    ];

    assert.deepEqual(
        mergeChatMessageTimeline(loaded, live).map((item) => item.id),
        ["history-user-1", "history-ai-1"]
    );
});

test("keeps an intentionally repeated user message as a separate event", () => {
    const loaded = [
        message("history-user-1", "user", "ข้อความเดิม"),
        message("history-ai-1", "assistant", "คำตอบแรก"),
    ];
    const live = [
        message("temp-user-1", "user", "ข้อความเดิม"),
        message("temp-ai-1", "assistant", "คำตอบแรก"),
        message("temp-user-2", "user", "ข้อความเดิม"),
        message("temp-ai-2", "assistant", "คำตอบที่สอง"),
    ];

    const merged = mergeChatMessageTimeline(loaded, live);
    assert.deepEqual(
        merged.map((item) => item.id),
        [
            "history-user-1",
            "history-ai-1",
            "temp-user-2",
            "temp-ai-2",
        ]
    );
    assert.equal(
        merged.filter(
            (item) => item.role === "user" && item.parts[0].text === "ข้อความเดิม"
        ).length,
        2
    );
});

test("appends a new live event when an existing session has no overlap", () => {
    const loaded = [
        message("history-user-1", "user", "ข้อความก่อนหน้า"),
        message("history-ai-1", "assistant", "คำตอบก่อนหน้า"),
    ];
    const live = [message("temp-user-2", "user", "ข้อความก่อนหน้า")];

    assert.deepEqual(
        mergeChatMessageTimeline(loaded, live).map((item) => item.id),
        ["history-user-1", "history-ai-1", "temp-user-2"]
    );
});

test("preserves timestamp order within both authoritative sequences", () => {
    const loaded = [
        message("history-user-1", "user", "A", "2026-08-12T08:50:00Z"),
        message("history-ai-1", "assistant", "B", "2026-08-12T08:50:01Z"),
    ];
    const live = [
        message("temp-user-2", "user", "A", "2026-08-12T08:56:00Z"),
        message("temp-ai-2", "assistant", "C", "2026-08-12T08:56:01Z"),
    ];

    assert.deepEqual(
        mergeChatMessageTimeline(loaded, live).map((item) => item.createdAt),
        [
            "2026-08-12T08:50:00Z",
            "2026-08-12T08:50:01Z",
            "2026-08-12T08:56:00Z",
            "2026-08-12T08:56:01Z",
        ]
    );
});
