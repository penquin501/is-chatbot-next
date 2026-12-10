import assert from "node:assert/strict";
import test from "node:test";

import {
    consumeFreshChatSession,
    FRESH_CHAT_SESSION_KEY,
} from "./returning-greeting-state.ts";

function memoryStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        getItem: (key) => values.get(key) ?? null,
        removeItem: (key) => values.delete(key),
        values,
    };
}

test("suppresses a returning greeting once for the session created in this tab", () => {
    const storage = memoryStorage({ [FRESH_CHAT_SESSION_KEY]: "session-1" });

    assert.equal(consumeFreshChatSession(storage, "session-1"), true);
    assert.equal(consumeFreshChatSession(storage, "session-1"), false);
});

test("keeps the returning greeting for a different existing session", () => {
    const storage = memoryStorage({ [FRESH_CHAT_SESSION_KEY]: "session-1" });

    assert.equal(consumeFreshChatSession(storage, "session-2"), false);
    assert.equal(storage.values.get(FRESH_CHAT_SESSION_KEY), "session-1");
});
