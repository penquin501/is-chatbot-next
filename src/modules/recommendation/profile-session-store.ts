import { RecommendationProfile } from "./profile-types";
import { INITIAL_RECOMMENDATION_PROFILE } from "./profile-state";

// in-memory store (temporary)
const profileStore = new Map<string, RecommendationProfile>();

export function getProfileBySessionId(sessionId: string): RecommendationProfile {
    return profileStore.get(sessionId) ?? INITIAL_RECOMMENDATION_PROFILE;
}

export function setProfileBySessionId(
    sessionId: string,
    profile: RecommendationProfile
) {
    profileStore.set(sessionId, profile);
}