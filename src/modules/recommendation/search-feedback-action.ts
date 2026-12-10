import {
    adaptRecommendationProfile,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";

export const REJECT_ALL_SEARCH_MESSAGE =
    "รถที่แนะนำมาทั้งชุดยังไม่ตรงใจ";
export const REJECT_ALL_SEARCH_FOLLOW_UP =
    "เข้าใจครับ งั้นผมขอถามให้ตรงจุดเลย ที่ไม่ถูกใจคือเรื่องราคา หรือเรื่องตัวรถครับ";

export type RejectAllSearchInteraction = {
    type: "reject_all_search";
    searchId: string;
};

type SearchPresentationEvent = {
    id: string;
    searchId: string;
};

export function isLatestPresentationForSearch(
    events: SearchPresentationEvent[],
    event: SearchPresentationEvent
): boolean {
    for (let index = events.length - 1; index >= 0; index -= 1) {
        if (events[index].searchId === event.searchId) {
            return events[index].id === event.id;
        }
    }
    return false;
}

export function parseRejectAllSearchInteraction(
    value: unknown
): RejectAllSearchInteraction | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const candidate = value as Record<string, unknown>;
    if (
        candidate.type !== "reject_all_search" ||
        typeof candidate.searchId !== "string" ||
        candidate.searchId.trim() === ""
    ) {
        return null;
    }
    return {
        type: "reject_all_search",
        searchId: candidate.searchId.trim(),
    };
}

export function profileContainsSearch(
    profile: RecommendationProfile,
    searchId: string
): boolean {
    const complete = adaptRecommendationProfile(profile);
    return [
        ...complete.cycleHistory.flatMap(
            (archive) => archive.cycle.searchSnapshots
        ),
        ...complete.activeCycle.searchSnapshots,
    ].some((snapshot) => snapshot.searchId === searchId);
}
