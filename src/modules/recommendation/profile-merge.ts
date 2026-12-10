import { type RecommendationProfile } from "./profile-types.ts";

/**
 * helper: merge array + remove duplicates
 */
function mergeArray(
    current: string[],
    incoming: string[]
): string[] {
    const set = new Set([
        ...current.map(v => v.toLowerCase()),
        ...incoming.map(v => v.toLowerCase()),
    ]);

    return Array.from(set);
}

/**
 * Merge profile ใหม่เข้า profile เดิม
 */
export function mergeProfile(
    current: RecommendationProfile,
    incoming: RecommendationProfile
): RecommendationProfile {
    return {
        // Preserve every canonical scope. The incoming value here is the
        // normalized legacy search criteria only, so rebuilding this object
        // from individual legacy fields would silently delete Wishlist,
        // interest evidence and recommendation-cycle state.
        ...current,

        // Budget
        budgetMin:
            incoming.budgetMin !== null
                ? incoming.budgetMin
                : current.budgetMin,

        budgetMax:
            incoming.budgetMax !== null
                ? incoming.budgetMax
                : current.budgetMax,

        // Brands
        preferredBrands: mergeArray(
            current.preferredBrands,
            incoming.preferredBrands
        ),

        avoidBrands: mergeArray(
            current.avoidBrands,
            incoming.avoidBrands
        ),

        // Body Types
        preferredBodyTypes: mergeArray(
            current.preferredBodyTypes,
            incoming.preferredBodyTypes
        ),

        // field เสริม — override เมื่อมีค่าใหม่ (แบบเดียวกับ budget)
        yearMin:
            incoming.yearMin !== null ? incoming.yearMin : current.yearMin,

        yearMax:
            incoming.yearMax !== null ? incoming.yearMax : current.yearMax,

        transmission:
            incoming.transmission !== null
                ? incoming.transmission
                : current.transmission,

        maxMileage:
            incoming.maxMileage !== null
                ? incoming.maxMileage
                : current.maxMileage,
    };
}
