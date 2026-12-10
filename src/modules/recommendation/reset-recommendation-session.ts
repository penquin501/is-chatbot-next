import type { Pool, PoolClient } from "pg";

import type { RecommendationProfile } from "./profile-types.ts";
import {
    RecommendationProfileRepository,
    type StoredRecommendationProfile,
} from "./profile-repository.ts";

type TransactionPool = Pick<Pool, "connect">;

export class RecommendationResetError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "RecommendationResetError";
    }
}

async function profileEmbeddingTableExists(
    client: PoolClient
): Promise<boolean> {
    const result = await client.query<{ table_name: string | null }>(
        "SELECT to_regclass('public.profile_embeddings')::text AS table_name"
    );
    return result.rows[0]?.table_name !== null;
}

export async function resetRecommendationSession(params: {
    pool: TransactionPool;
    sessionId: string;
    userId: string;
    restartedProfile: RecommendationProfile;
    lastExtractedProfile: RecommendationProfile;
}): Promise<StoredRecommendationProfile> {
    const client = await params.pool.connect();
    try {
        await client.query("BEGIN");

        const session = await client.query<{ user_id: string }>(
            `
            SELECT user_id
            FROM chat_sessions
            WHERE id = $1
            FOR UPDATE
            `,
            [params.sessionId]
        );
        if (
            !session.rows[0] ||
            session.rows[0].user_id !== params.userId
        ) {
            throw new RecommendationResetError(
                "session not found or ownership changed"
            );
        }

        const repository = new RecommendationProfileRepository(client);
        const stored = await repository.save({
            sessionId: params.sessionId,
            userId: params.userId,
            currentProfile: params.restartedProfile,
            lastExtractedProfile: params.lastExtractedProfile,
            isValid: true,
            errors: [],
        });

        const summary = await client.query(
            `
            UPDATE chat_sessions
            SET summary = ''
            WHERE id = $1 AND user_id = $2
            RETURNING id
            `,
            [params.sessionId, params.userId]
        );
        if (summary.rowCount !== 1) {
            throw new RecommendationResetError(
                "session summary reset did not update exactly one row"
            );
        }

        if (await profileEmbeddingTableExists(client)) {
            await client.query(
                `
                DELETE FROM profile_embeddings
                WHERE metadata->>'sessionId' = $1
                `,
                [params.sessionId]
            );
        }

        await client.query("COMMIT");
        return stored;
    } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
}

