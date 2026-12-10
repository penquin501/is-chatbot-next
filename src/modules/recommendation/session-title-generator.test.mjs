import assert from "node:assert/strict";
import test from "node:test";

import {
    generateSessionTitle,
    updateReadySessionTitle,
} from "./session-title-generator.ts";

function fakePool(handler) {
    const calls = [];
    const client = {
        async query(text, values = []) {
            const sql = text.trim().replace(/\s+/g, " ");
            calls.push({ sql, values });
            return handler(sql, values);
        },
        release() {},
    };
    return {
        calls,
        pool: {
            async connect() {
                return client;
            },
        },
    };
}

test("generates a compact title only from a ready profile summary", async () => {
    let messages = [];
    const title = await generateSessionTitle(
        "งบไม่เกิน 700,000 บาท · รถเก๋ง · สนใจ honda · ปี 2019 ขึ้นไป",
        {
            model: {
                async invoke(input) {
                    messages = input;
                    return { content: "Honda รถเก๋ง ปี 2019+ งบ 7 แสน" };
                },
            },
        }
    );

    assert.equal(title, "Honda รถเก๋ง ปี 2019+ งบ 7 แสน");
    assert.match(messages.at(-1).content, /งบไม่เกิน 700,000 บาท/);
});

test("normalizes one-line output and limits the stored title length", async () => {
    const title = await generateSessionTitle("รถเก๋ง", {
        model: {
            async invoke() {
                return { content: `“${"ชื่อยาว".repeat(30)}”\nคำอธิบาย` };
            },
        },
    });

    assert.equal(title.length, 60);
    assert.doesNotMatch(title, /\n/);
});

test("does not call the model before a non-empty ready summary exists", async () => {
    let called = false;
    const title = await generateSessionTitle("   ", {
        model: {
            async invoke() {
                called = true;
                return { content: "ไม่ควรถูกใช้" };
            },
        },
    });

    assert.equal(title, null);
    assert.equal(called, false);
});

test("updates an initial title after the ready summary is generated", async () => {
    const updatedSession = {
        id: "session-1",
        title: "Honda รถเก๋ง ปี 2019+",
        title_source: "ai",
        created_at: "2026-08-26T00:00:00.000Z",
        user_id: "user-1",
        message_count: "0",
    };
    const { pool, calls } = fakePool(async () => ({ rows: [updatedSession] }));

    const title = await updateReadySessionTitle({
        pool,
        sessionId: "session-1",
        userId: "user-1",
        summary: "รถเก๋ง · สนใจ honda · ปี 2019 ขึ้นไป",
        model: {
            async invoke() {
                return { content: "Honda รถเก๋ง ปี 2019+" };
            },
        },
    });

    assert.equal(title, "Honda รถเก๋ง ปี 2019+");
    assert.match(calls[0].sql, /title_source IN \('initial', 'ai'\)/);
});

test("keeps a user-owned title instead of overwriting it", async () => {
    let count = 0;
    const { pool } = fakePool(async () => {
        count += 1;
        return count === 1
            ? { rows: [] }
            : { rows: [{ title_source: "user" }] };
    });

    const title = await updateReadySessionTitle({
        pool,
        sessionId: "session-1",
        userId: "user-1",
        summary: "รถเก๋ง · สนใจ honda",
        model: {
            async invoke() {
                return { content: "Honda รถเก๋ง" };
            },
        },
    });

    assert.equal(title, null);
});

test("isolates model failure from the chat flow", async () => {
    const { pool, calls } = fakePool(async () => {
        throw new Error("database must not be called");
    });

    const title = await updateReadySessionTitle({
        pool,
        sessionId: "session-1",
        userId: "user-1",
        summary: "รถเก๋ง · งบไม่เกิน 500,000 บาท",
        model: {
            async invoke() {
                throw new Error("provider unavailable");
            },
        },
    });

    assert.equal(title, null);
    assert.equal(calls.length, 0);
});
