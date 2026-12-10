import type { Pool } from "pg";

import { OwnedSessionNotFoundError } from "./session-access-policy.ts";

type SessionPool = Pick<Pool, "connect">;

export type SessionTitleSource = "initial" | "ai" | "user";

export const SESSION_TITLE_MAX_LENGTH = 60;

export class InvalidSessionTitleError extends Error {
    constructor() {
        super(`Session title must contain 1-${SESSION_TITLE_MAX_LENGTH} characters`);
        this.name = "InvalidSessionTitleError";
    }
}

export function normalizeSessionTitle(title: unknown): string {
    if (typeof title !== "string") throw new InvalidSessionTitleError();

    const normalized = title.trim().replace(/\s+/g, " ");
    if (
        normalized.length === 0 ||
        normalized.length > SESSION_TITLE_MAX_LENGTH
    ) {
        throw new InvalidSessionTitleError();
    }

    return normalized;
}

export type ChatSessionListItem = {
    id: string;
    title: string;
    title_source: SessionTitleSource;
    created_at: string;
    user_id: string;
    message_count: string;
};

export async function listOwnedSessions(
    pool: SessionPool,
    userId: string
): Promise<ChatSessionListItem[]> {
    const client = await pool.connect();
    try {
        const result = await client.query<ChatSessionListItem>(
            `
            SELECT
                id,
                title,
                title_source,
                created_at,
                user_id,
                (
                    SELECT COUNT(*)
                    FROM chat_messages
                    WHERE session_id = chat_sessions.id::text
                ) AS message_count
            FROM chat_sessions
            WHERE user_id = $1
            ORDER BY created_at DESC
            LIMIT 50
            `,
            [userId]
        );
        return result.rows;
    } finally {
        client.release();
    }
}

export async function getOwnedSession(
    pool: SessionPool,
    sessionId: string,
    userId: string
): Promise<ChatSessionListItem> {
    const client = await pool.connect();
    try {
        const result = await client.query<ChatSessionListItem>(
            `
            SELECT
                id,
                title,
                title_source,
                created_at,
                user_id,
                (
                    SELECT COUNT(*)
                    FROM chat_messages
                    WHERE session_id = chat_sessions.id::text
                ) AS message_count
            FROM chat_sessions
            WHERE id = $1 AND user_id = $2
            LIMIT 1
            `,
            [sessionId, userId]
        );
        if (!result.rows[0]) throw new OwnedSessionNotFoundError();
        return result.rows[0];
    } finally {
        client.release();
    }
}

export async function createOwnedSession(
    pool: SessionPool,
    userId: string,
    title?: unknown
): Promise<ChatSessionListItem> {
    const normalizedTitle =
        typeof title === "string" && title.trim() !== ""
            ? title.trim()
            : "New Chat";
    const client = await pool.connect();
    try {
        const result = await client.query<ChatSessionListItem>(
            `
            INSERT INTO chat_sessions (title, user_id)
            VALUES ($1, $2)
            RETURNING id, title, title_source, created_at, user_id, '0'::text AS message_count
            `,
            [normalizedTitle, userId]
        );
        return result.rows[0];
    } finally {
        client.release();
    }
}

export async function updateOwnedSessionTitle(
    pool: SessionPool,
    params: { sessionId: string; userId: string; title: string }
): Promise<ChatSessionListItem> {
    const normalizedTitle = normalizeSessionTitle(params.title);
    const client = await pool.connect();
    try {
        const result = await client.query<ChatSessionListItem>(
            `
            UPDATE chat_sessions
            SET title = $1, title_source = 'user'
            WHERE id = $2 AND user_id = $3
            RETURNING id, title, title_source, created_at, user_id, '0'::text AS message_count
            `,
            [normalizedTitle, params.sessionId, params.userId]
        );
        if (!result.rows[0]) throw new OwnedSessionNotFoundError();
        return result.rows[0];
    } finally {
        client.release();
    }
}

export async function updateOwnedSessionTitleFromAi(
    pool: SessionPool,
    params: { sessionId: string; userId: string; title: string }
): Promise<ChatSessionListItem | null> {
    const client = await pool.connect();
    try {
        const result = await client.query<ChatSessionListItem>(
            `
            UPDATE chat_sessions
            SET title = $1, title_source = 'ai'
            WHERE id = $2
              AND user_id = $3
              AND title_source IN ('initial', 'ai')
            RETURNING id, title, title_source, created_at, user_id, '0'::text AS message_count
            `,
            [params.title, params.sessionId, params.userId]
        );
        if (result.rows[0]) return result.rows[0];

        const owned = await client.query<{ title_source: SessionTitleSource }>(
            `
            SELECT title_source
            FROM chat_sessions
            WHERE id = $1 AND user_id = $2
            LIMIT 1
            `,
            [params.sessionId, params.userId]
        );
        if (!owned.rows[0]) throw new OwnedSessionNotFoundError();

        return null;
    } finally {
        client.release();
    }
}

export async function deleteOwnedSession(
    pool: SessionPool,
    params: { sessionId: string; userId: string }
): Promise<void> {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const owned = await client.query<{ id: string }>(
            `
            SELECT id
            FROM chat_sessions
            WHERE id = $1 AND user_id = $2
            FOR UPDATE
            `,
            [params.sessionId, params.userId]
        );
        if (!owned.rows[0]) throw new OwnedSessionNotFoundError();

        await client.query(
            "DELETE FROM chat_messages WHERE session_id = $1",
            [params.sessionId]
        );
        const deleted = await client.query<{ id: string }>(
            `
            DELETE FROM chat_sessions
            WHERE id = $1 AND user_id = $2
            RETURNING id
            `,
            [params.sessionId, params.userId]
        );
        if (!deleted.rows[0]) throw new OwnedSessionNotFoundError();

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}
