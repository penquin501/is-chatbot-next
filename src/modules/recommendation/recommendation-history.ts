import type {
    CarSearchSnapshot,
    RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import { adaptRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    buildRecommendationPresentation,
    type RecommendationPresentation,
} from "./recommendation-presentation.ts";

export type RecommendationHistoryMessage = {
    id: string;
    role: "user" | "assistant";
    createdAt: string;
};

export type RecommendationHistoryEvent = {
    id: string;
    type: "car-search" | "car-ranking";
    searchId: string;
    occurredAt: string;
    afterMessageId: string | null;
    presentation: RecommendationPresentation;
};

function allSearchSnapshots(profile: RecommendationProfile): CarSearchSnapshot[] {
    const complete = adaptRecommendationProfile(profile);
    const snapshots = [
        ...complete.cycleHistory.flatMap(
            (archive) => archive.cycle.searchSnapshots
        ),
        ...complete.activeCycle.searchSnapshots,
    ];
    const unique = new Map<string, CarSearchSnapshot>();
    snapshots.forEach((snapshot) => unique.set(snapshot.searchId, snapshot));
    return [...unique.values()].sort((left, right) =>
        left.searchedAt.localeCompare(right.searchedAt)
    );
}

function assistantAnchor(
    messages: RecommendationHistoryMessage[],
    occurredAt: string
): string | null {
    const occurredMs = Date.parse(occurredAt);
    const assistants = messages.filter(
        (message) => message.role === "assistant"
    );
    if (assistants.length === 0) return null;

    const following = Number.isFinite(occurredMs)
        ? assistants.find((message) => {
              const messageMs = Date.parse(message.createdAt);
              return Number.isFinite(messageMs) && messageMs >= occurredMs;
          })
        : null;

    return (following ?? assistants[assistants.length - 1]).id;
}

/**
 * Rebuilds presentation events from the persisted profile. Existing records do
 * not contain a message id, so the first assistant message stored after the
 * search/ranking timestamp is used as a deterministic legacy anchor.
 */
export function buildRecommendationHistoryEvents(params: {
    messages: RecommendationHistoryMessage[];
    profile: RecommendationProfile | null;
}): RecommendationHistoryEvent[] {
    if (!params.profile) return [];

    return allSearchSnapshots(params.profile).flatMap((snapshot) => {
        if (snapshot.rankings.length === 0) {
            return [
                {
                    id: `${snapshot.searchId}:search`,
                    type: "car-search" as const,
                    searchId: snapshot.searchId,
                    occurredAt: snapshot.searchedAt,
                    afterMessageId: assistantAnchor(
                        params.messages,
                        snapshot.searchedAt
                    ),
                    presentation: buildRecommendationPresentation(snapshot),
                },
            ];
        }

        return snapshot.rankings.map((ranking, index) => {
            const occurredAt = ranking.rankedAt || snapshot.searchedAt;
            return {
                id: `${snapshot.searchId}:ranking:${ranking.rankingRevision}`,
                type: index === 0 ? "car-search" : "car-ranking",
                searchId: snapshot.searchId,
                occurredAt,
                afterMessageId: assistantAnchor(params.messages, occurredAt),
                presentation: buildRecommendationPresentation({
                    ...snapshot,
                    rankings: snapshot.rankings.slice(0, index + 1),
                }),
            };
        });
    });
}
