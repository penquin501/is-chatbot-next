import type { Pool } from "pg";

import {
    adaptRecommendationProfile,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import { OwnedSessionNotFoundError } from "./session-access-policy.ts";

type FeedbackPool = Pick<Pool, "connect">;

export type RecommendationFeedbackTarget = "expert" | "car" | "search";

export type SearchFeedbackSnapshot = {
    contractVersion: "dashboard-a-v1";
    source: "chat_ui";
    searchId: string;
    cycleId: string;
    searchedAt: string;
    criteria: Record<string, unknown>;
    rawCandidateCount: number;
    presentedCandidateCount: number;
};

export class FeedbackSearchNotFoundError extends Error {
    constructor() {
        super("search not found in session");
        this.name = "FeedbackSearchNotFoundError";
    }
}

export function buildSearchFeedbackSnapshot(
    profile: RecommendationProfile,
    searchId: string
): SearchFeedbackSnapshot {
    const complete = adaptRecommendationProfile(profile);
    const snapshots = [
        ...complete.cycleHistory.flatMap(
            (archive) => archive.cycle.searchSnapshots
        ),
        ...complete.activeCycle.searchSnapshots,
    ];
    const snapshot = snapshots.find((item) => item.searchId === searchId);
    if (!snapshot) throw new FeedbackSearchNotFoundError();

    const requestProfile = snapshot.requestBody.profile;
    const criteria =
        requestProfile &&
        typeof requestProfile === "object" &&
        !Array.isArray(requestProfile)
            ? (requestProfile as Record<string, unknown>)
            : {};
    const latestRanking = snapshot.rankings[snapshot.rankings.length - 1];
    const presentedCandidateCount = latestRanking
        ? latestRanking.candidateScores.filter((candidate) => candidate.rank !== null)
              .length
        : snapshot.candidates.filter((candidate) => candidate.status !== "excluded")
              .length;

    return {
        contractVersion: "dashboard-a-v1",
        source: "chat_ui",
        searchId: snapshot.searchId,
        cycleId: snapshot.cycleId,
        searchedAt: snapshot.searchedAt,
        criteria,
        rawCandidateCount: snapshot.rawCandidateCount,
        presentedCandidateCount,
    };
}

export async function saveOwnedRecommendationFeedback(
    pool: FeedbackPool,
    params: {
        sessionId: string;
        userId: string;
        targetType: RecommendationFeedbackTarget;
        targetId: string;
        vote: "up" | "down" | null;
        selected: boolean | null;
        criteriaSnapshot?: SearchFeedbackSnapshot | null;
    }
): Promise<void> {
    const client = await pool.connect();
    try {
        const result = await client.query<{ session_id: string }>(
            `
            INSERT INTO recommendation_feedback
                (session_id, target_type, target_id, vote, selected, criteria_snapshot, updated_at)
            SELECT $1, $3, $4, $5, COALESCE($6, false), $7::jsonb, NOW()
            WHERE EXISTS (
                SELECT 1
                FROM chat_sessions
                WHERE id = $1 AND user_id = $2
            )
            ON CONFLICT (session_id, target_type, target_id)
            DO UPDATE SET
                vote = COALESCE($5, recommendation_feedback.vote),
                selected = COALESCE($6, recommendation_feedback.selected),
                criteria_snapshot = COALESCE($7::jsonb, recommendation_feedback.criteria_snapshot),
                updated_at = NOW()
            RETURNING session_id
            `,
            [
                params.sessionId,
                params.userId,
                params.targetType,
                params.targetId,
                params.vote,
                params.selected,
                params.criteriaSnapshot
                    ? JSON.stringify(params.criteriaSnapshot)
                    : null,
            ]
        );

        if (!result.rows[0]) throw new OwnedSessionNotFoundError();
    } finally {
        client.release();
    }
}
