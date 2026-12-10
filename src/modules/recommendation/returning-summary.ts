import { buildProfileSummary } from "./profile-summary.ts";
import { adaptRecommendationProfile } from "./profile-types.ts";

/**
 * The canonical recommendation profile is the source of truth for a returning
 * greeting. The denormalized session summary remains a compatibility fallback
 * for sessions that do not have a stored profile yet.
 */
export function resolveReturningSummary(
    storedSummary: unknown,
    currentProfile: unknown
): string {
    if (currentProfile !== null && currentProfile !== undefined) {
        const profileSummary = buildProfileSummary(
            adaptRecommendationProfile(currentProfile)
        );
        if (profileSummary) return profileSummary;
    }

    return typeof storedSummary === "string" ? storedSummary.trim() : "";
}
