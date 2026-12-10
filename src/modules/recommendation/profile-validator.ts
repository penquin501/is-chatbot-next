import {
    ALLOWED_BODY_TYPES,
    ALLOWED_TRANSMISSIONS,
    type RecommendationProfile,
} from "./profile-types.ts";

export type ValidationResult = {
    isValid: boolean;
    errors: string[];
};

export function validateProfile(
    profile: RecommendationProfile
): ValidationResult {
    const errors: string[] = [];

    const {
        budgetMin,
        budgetMax,
        preferredBrands,
        avoidBrands,
        preferredBodyTypes,
        yearMin,
        yearMax,
        transmission,
        maxMileage,
    } = profile;

    // 1. Budget validation
    if (
        budgetMin !== null &&
        budgetMax !== null &&
        budgetMin > budgetMax
    ) {
        errors.push("budgetMin must be less than or equal to budgetMax");
    }

    // 2. Budget must be positive
    if (budgetMin !== null && budgetMin < 0) {
        errors.push("budgetMin must be a positive number");
    }

    if (budgetMax !== null && budgetMax < 0) {
        errors.push("budgetMax must be a positive number");
    }

    // 3. Body type must be in allowed list
    for (const type of preferredBodyTypes) {
        if (!ALLOWED_BODY_TYPES.some((allowed) => allowed === type)) {
            errors.push(`invalid bodyType: ${type}`);
        }
    }

    // 4. Brand conflict (preferred vs avoid)
    const preferredSet = new Set(preferredBrands.map(b => b.toLowerCase()));
    const avoidSet = new Set(avoidBrands.map(b => b.toLowerCase()));

    for (const brand of preferredSet) {
        if (avoidSet.has(brand)) {
            errors.push(`brand conflict: ${brand} is both preferred and avoided`);
        }
    }

    // 5. Year validation (field เสริม)
    if (yearMin !== null && yearMax !== null && yearMin > yearMax) {
        errors.push("yearMin must be less than or equal to yearMax");
    }

    if (yearMin !== null && yearMin < 0) {
        errors.push("yearMin must be a positive number");
    }

    if (yearMax !== null && yearMax < 0) {
        errors.push("yearMax must be a positive number");
    }

    // 6. Mileage validation (field เสริม)
    if (maxMileage !== null && maxMileage < 0) {
        errors.push("maxMileage must be a positive number");
    }

    // 7. Transmission must be in allowed list (field เสริม)
    if (
        transmission !== null &&
        !ALLOWED_TRANSMISSIONS.includes(transmission)
    ) {
        errors.push(`invalid transmission: ${transmission}`);
    }

    return {
        isValid: errors.length === 0,
        errors,
    };
}
