import assert from "node:assert/strict";
import test from "node:test";

import {
    createOwnedSession,
    deleteOwnedSession,
    getOwnedSession,
    InvalidSessionTitleError,
    listOwnedSessions,
    normalizeSessionTitle,
    updateOwnedSessionTitle,
    updateOwnedSessionTitleFromAi,
} from "./session-crud.ts";
import { OwnedSessionNotFoundError } from "./session-access-policy.ts";

function fakePool(handler) {
    const calls = [];
    const client = {
        async query(text, values = []) {
            const sql = text.trim().replace(/\s+/g, " ");
            calls.push({ sql, values });
            return handler(sql, values);
        },
        release() {
            calls.push({ sql: "RELEASE", values: [] });
        },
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

const session = {
    id: "session-1",
    title: "รถครอบครัว",
    title_source: "initial",
    created_at: "2026-07-26T00:00:00.000Z",
    user_id: "user-1",
    message_count: "2",
};

test("lists only sessions belonging to the authenticated user", async () => {
    const { pool, calls } = fakePool(async () => ({ rows: [session] }));

    const sessions = await listOwnedSessions(pool, "user-1");

    assert.deepEqual(sessions, [session]);
    assert.match(calls[0].sql, /WHERE user_id = \$1/);
    assert.deepEqual(calls[0].values, ["user-1"]);
});

test("reads and renames a session with both session and owner IDs", async () => {
    const { pool, calls } = fakePool(async () => ({ rows: [session] }));

    await getOwnedSession(pool, "session-1", "user-1");
    await updateOwnedSessionTitle(pool, {
        sessionId: "session-1",
        userId: "user-1",
        title: "ชื่อใหม่",
    });

    assert.match(calls[0].sql, /WHERE id = \$1 AND user_id = \$2/);
    assert.deepEqual(calls[0].values, ["session-1", "user-1"]);
    assert.match(calls[2].sql, /WHERE id = \$2 AND user_id = \$3/);
    assert.deepEqual(calls[2].values, ["ชื่อใหม่", "session-1", "user-1"]);
    assert.match(calls[2].sql, /title_source = 'user'/);
});

test("normalizes a user title before saving it", async () => {
    const { pool, calls } = fakePool(async () => ({ rows: [session] }));

    await updateOwnedSessionTitle(pool, {
        sessionId: "session-1",
        userId: "user-1",
        title: "  รถสำหรับ   ไปทำงาน  ",
    });

    assert.equal(normalizeSessionTitle("  รถสำหรับ   ไปทำงาน  "), "รถสำหรับ ไปทำงาน");
    assert.equal(calls[0].values[0], "รถสำหรับ ไปทำงาน");
});

test("rejects empty and overlong user titles before opening a connection", async () => {
    const { pool, calls } = fakePool(async () => ({ rows: [session] }));

    await assert.rejects(
        () =>
            updateOwnedSessionTitle(pool, {
                sessionId: "session-1",
                userId: "user-1",
                title: "   ",
            }),
        InvalidSessionTitleError
    );
    await assert.rejects(
        () =>
            updateOwnedSessionTitle(pool, {
                sessionId: "session-1",
                userId: "user-1",
                title: "ก".repeat(61),
            }),
        InvalidSessionTitleError
    );
    assert.equal(calls.length, 0);
});

test("creates a session only for the authenticated user", async () => {
    const { pool, calls } = fakePool(async () => ({ rows: [session] }));

    await createOwnedSession(pool, "verified-user", "รถคันแรก");

    assert.deepEqual(calls[0].values, ["รถคันแรก", "verified-user"]);
});

test("allows AI to replace only an initial or AI-owned title", async () => {
    const aiSession = { ...session, title: "Honda รถเก๋ง", title_source: "ai" };
    const { pool, calls } = fakePool(async () => ({ rows: [aiSession] }));

    const updated = await updateOwnedSessionTitleFromAi(pool, {
        sessionId: "session-1",
        userId: "user-1",
        title: "Honda รถเก๋ง",
    });

    assert.deepEqual(updated, aiSession);
    assert.match(calls[0].sql, /title_source IN \('initial', 'ai'\)/);
    assert.match(calls[0].sql, /title_source = 'ai'/);
    assert.deepEqual(calls[0].values, ["Honda รถเก๋ง", "session-1", "user-1"]);
});

test("does not let AI overwrite a user-owned title", async () => {
    let queryCount = 0;
    const { pool, calls } = fakePool(async () => {
        queryCount += 1;
        if (queryCount === 1) return { rows: [] };
        return { rows: [{ title_source: "user" }] };
    });

    const updated = await updateOwnedSessionTitleFromAi(pool, {
        sessionId: "session-1",
        userId: "user-1",
        title: "ชื่อจาก AI",
    });

    assert.equal(updated, null);
    assert.match(calls[1].sql, /WHERE id = \$1 AND user_id = \$2/);
});

test("does not reveal a non-owned session during an AI title update", async () => {
    const { pool } = fakePool(async () => ({ rows: [] }));

    await assert.rejects(
        () =>
            updateOwnedSessionTitleFromAi(pool, {
                sessionId: "another-session",
                userId: "user-1",
                title: "ชื่อจาก AI",
            }),
        OwnedSessionNotFoundError
    );
});

test("stops a non-owner before deleting messages", async () => {
    const { pool, calls } = fakePool(async (sql) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.startsWith("SELECT id")) return { rows: [] };
        throw new Error(`unexpected query: ${sql}`);
    });

    await assert.rejects(
        () =>
            deleteOwnedSession(pool, {
                sessionId: "another-session",
                userId: "user-1",
            }),
        OwnedSessionNotFoundError
    );

    assert.equal(
        calls.some((call) => call.sql.startsWith("DELETE FROM chat_messages")),
        false
    );
    assert.ok(calls.some((call) => call.sql === "ROLLBACK"));
});

test("locks, deletes and commits an owned session in order", async () => {
    const { pool, calls } = fakePool(async (sql) => {
        if (sql === "BEGIN" || sql === "COMMIT") return { rows: [] };
        if (sql.startsWith("SELECT id")) return { rows: [{ id: "session-1" }] };
        if (sql.startsWith("DELETE FROM chat_messages")) return { rows: [] };
        if (sql.startsWith("DELETE FROM chat_sessions")) {
            return { rows: [{ id: "session-1" }] };
        }
        throw new Error(`unexpected query: ${sql}`);
    });

    await deleteOwnedSession(pool, {
        sessionId: "session-1",
        userId: "user-1",
    });

    assert.deepEqual(
        calls.map((call) => call.sql),
        [
            "BEGIN",
            "SELECT id FROM chat_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE",
            "DELETE FROM chat_messages WHERE session_id = $1",
            "DELETE FROM chat_sessions WHERE id = $1 AND user_id = $2 RETURNING id",
            "COMMIT",
            "RELEASE",
        ]
    );
});
