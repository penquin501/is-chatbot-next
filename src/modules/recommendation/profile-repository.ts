import type { Pool, PoolClient, QueryResultRow } from "pg";

import {
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";

type Queryable = Pick<Pool | PoolClient, "query">;

type RecommendationProfileDatabaseRow = QueryResultRow & {
    session_id: string;
    user_id: string;
    current_profile: unknown;
    last_extracted_profile: unknown;
    is_valid: boolean;
    errors: unknown;
    created_at: string | Date;
    updated_at: string | Date;
};

export type StoredRecommendationProfile = {
    sessionId: string;
    userId: string;
    currentProfile: CompleteRecommendationProfile;
    lastExtractedProfile: CompleteRecommendationProfile;
    isValid: boolean;
    errors: string[];
    createdAt: string;
    updatedAt: string;
};

export type SaveRecommendationProfileInput = {
    sessionId: string;
    userId: string;
    currentProfile: RecommendationProfile;
    lastExtractedProfile: RecommendationProfile;
    isValid: boolean;
    errors: string[];
};

function dateText(value: string | Date): string {
    return value instanceof Date ? value.toISOString() : value;
}

function stringErrors(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
}

function mapRow(row: RecommendationProfileDatabaseRow): StoredRecommendationProfile {
    return {
        sessionId: row.session_id,
        userId: row.user_id,
        currentProfile: adaptRecommendationProfile(row.current_profile),
        lastExtractedProfile: adaptRecommendationProfile(
            row.last_extracted_profile
        ),
        isValid: row.is_valid,
        errors: stringErrors(row.errors),
        createdAt: dateText(row.created_at),
        updatedAt: dateText(row.updated_at),
    };
}

/**
 * The persisted source of truth for recommendation profiles. The repository
 * deliberately uses the existing JSONB row; compatibility adaptation happens
 * on read and never writes merely because an old row was opened.
 */
export class RecommendationProfileRepository {
    private readonly database: Queryable;

    constructor(database: Queryable) {
        this.database = database;
    }

    async findBySessionId(
        sessionId: string
    ): Promise<StoredRecommendationProfile | null> {
        const result = await this.database.query<RecommendationProfileDatabaseRow>(
            `
            SELECT
                session_id,
                user_id,
                current_profile,
                last_extracted_profile,
                is_valid,
                errors,
                created_at,
                updated_at
            FROM chat_recommendation_profiles
            WHERE session_id = $1
            LIMIT 1
            `,
            [sessionId]
        );

        return result.rows[0] ? mapRow(result.rows[0]) : null;
    }

    async save(
        input: SaveRecommendationProfileInput
    ): Promise<StoredRecommendationProfile> {
        const currentProfile = adaptRecommendationProfile(input.currentProfile);
        const lastExtractedProfile = adaptRecommendationProfile(
            input.lastExtractedProfile
        );
        const result = await this.database.query<RecommendationProfileDatabaseRow>(
            `
            INSERT INTO chat_recommendation_profiles (
                session_id,
                user_id,
                current_profile,
                last_extracted_profile,
                is_valid,
                errors,
                created_at,
                updated_at
            )
            VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6::jsonb, NOW(), NOW())
            ON CONFLICT (session_id)
            DO UPDATE SET
                user_id = EXCLUDED.user_id,
                current_profile = CASE
                    WHEN EXCLUDED.is_valid THEN EXCLUDED.current_profile
                    ELSE chat_recommendation_profiles.current_profile
                END,
                last_extracted_profile = EXCLUDED.last_extracted_profile,
                is_valid = EXCLUDED.is_valid,
                errors = EXCLUDED.errors,
                updated_at = NOW()
            RETURNING
                session_id,
                user_id,
                current_profile,
                last_extracted_profile,
                is_valid,
                errors,
                created_at,
                updated_at
            `,
            [
                input.sessionId,
                input.userId,
                JSON.stringify(currentProfile),
                JSON.stringify(lastExtractedProfile),
                input.isValid,
                JSON.stringify(input.errors),
            ]
        );

        const row = result.rows[0];
        if (!row) throw new Error("profile save returned no row");
        return mapRow(row);
    }
}
