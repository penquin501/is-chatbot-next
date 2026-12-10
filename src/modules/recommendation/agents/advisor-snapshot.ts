import {
    adaptRecommendationProfile,
    type CarSearchSnapshot,
    type RecommendationProfile,
} from "../../../schema/recommendation-profile.schema.ts";

export function findAdvisorSearchSnapshot(params: {
    profile: RecommendationProfile;
    searchId: string;
}): CarSearchSnapshot | null {
    const profile = adaptRecommendationProfile(params.profile);
    const snapshots = [
        ...profile.cycleHistory.flatMap(
            (archive) => archive.cycle.searchSnapshots
        ),
        ...profile.activeCycle.searchSnapshots,
    ];
    return (
        snapshots.find((snapshot) => snapshot.searchId === params.searchId) ??
        null
    );
}
