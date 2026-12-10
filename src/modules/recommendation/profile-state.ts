import {
    createDefaultRecommendationProfile,
    type RecommendationProfile,
} from "@/modules/recommendation/profile-types";

// Compatibility constant for the existing production flow. New mutable state
// should call createInitialRecommendationProfile() to avoid shared nested data.
export const INITIAL_RECOMMENDATION_PROFILE: RecommendationProfile =
    createDefaultRecommendationProfile();

export function createInitialRecommendationProfile(): RecommendationProfile {
    return createDefaultRecommendationProfile();
}
