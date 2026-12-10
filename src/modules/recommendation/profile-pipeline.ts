import {
    type RecommendationProfile,
} from "./profile-types.ts";
import {
    normalizeBrand,
    normalizeBodyType,
    normalizeBudget,
    normalizeYear,
    normalizeTransmission,
    normalizeMileage,
} from "./profile-normalizer.ts";
import { mergeProfile } from "./profile-merge.ts";
import { validateProfile } from "./profile-validator.ts";
import { generateRecommendationExplanation } from "./recommendation-explainer.ts";
import type { RecommendationNextAction } from "./assistant-response-builder.ts";

export type ProfilePipelineResult = {
    profile: RecommendationProfile;
    isValid: boolean;
    errors: string[];
    missingFields: string[];
    nextAction: RecommendationNextAction;
    recommendationMessage: string | null;
};

/**
 * normalize incoming profile ก่อน merge
 */
function normalizeProfile(
    profile: RecommendationProfile
): RecommendationProfile {
    return {
        budgetMin:
            profile.budgetMin !== null
                ? normalizeBudget(profile.budgetMin)
                : null,

        budgetMax:
            profile.budgetMax !== null
                ? normalizeBudget(profile.budgetMax)
                : null,

        preferredBrands: profile.preferredBrands
            .map(normalizeBrand)
            .filter((value): value is string => value.length > 0),

        avoidBrands: profile.avoidBrands
            .map(normalizeBrand)
            .filter((value): value is string => value.length > 0),

        preferredBodyTypes: profile.preferredBodyTypes
            .map(normalizeBodyType)
            .filter((value): value is NonNullable<typeof value> => value !== null),

        // field เสริม
        yearMin: profile.yearMin !== null ? normalizeYear(profile.yearMin) : null,
        yearMax: profile.yearMax !== null ? normalizeYear(profile.yearMax) : null,
        transmission:
            profile.transmission !== null
                ? normalizeTransmission(profile.transmission)
                : null,
        maxMileage:
            profile.maxMileage !== null
                ? normalizeMileage(profile.maxMileage)
                : null,
    };
}

/**
 * หา field ที่ยังขาด เพื่อใช้ตัดสินใจ nextAction (ASK_MORE / READY)
 */
export function getMissingProfileFields(profile: RecommendationProfile): string[] {
    const missing: string[] = [];

    const hasBudget =
        profile.budgetMin !== null || profile.budgetMax !== null;

    const hasPreference =
        profile.preferredBrands.length > 0 ||
        profile.preferredBodyTypes.length > 0;

    if (!hasBudget) {
        missing.push("budget");
    }

    if (!hasPreference) {
        missing.push("preference");
    }

    return missing;
}

/**
 * รวม profile เดิม + ใหม่ แล้ว validate
 * ถ้า profile ครบและ valid (nextAction === "READY")
 * จะเรียก model เพิ่มอีก step เพื่ออธิบายแนวทางรถที่เหมาะกับ profile นี้
 *
 * หมายเหตุ: ยังไม่มี Car API ต่อจริง (Step 8 ยังไม่เริ่ม) จึง step นี้
 * จะ "อธิบายแนวทางจาก profile" เท่านั้น ไม่ใช่การเลือกรถจาก inventory จริง
 */
export async function processProfileUpdate(
    currentProfile: RecommendationProfile,
    incomingProfile: RecommendationProfile,
    options: { skipExplanation?: boolean } = {}
): Promise<ProfilePipelineResult> {
    const normalizedIncoming = normalizeProfile(incomingProfile);
    const mergedProfile = mergeProfile(currentProfile, normalizedIncoming);
    const validation = validateProfile(mergedProfile);

    const missingFields = getMissingProfileFields(mergedProfile);
    const nextAction: RecommendationNextAction =
        missingFields.length === 0 && validation.isValid ? "READY" : "ASK_MORE";

    let recommendationMessage: string | null = null;

    // skipExplanation: ใช้ใน streaming path ที่ route จะ stream explanation เองแบบ token
    if (nextAction === "READY" && validation.isValid && !options.skipExplanation) {
        recommendationMessage = await generateRecommendationExplanation(mergedProfile);
    }

    return {
        profile: mergedProfile,
        isValid: validation.isValid,
        errors: validation.errors,
        missingFields,
        nextAction,
        recommendationMessage,
    };
}
