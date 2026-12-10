import {
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
    type LegacyRecommendationCriteria,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";

const CRITERIA_FIELDS: Array<keyof LegacyRecommendationCriteria> = [
    "budgetMin",
    "budgetMax",
    "preferredBrands",
    "avoidBrands",
    "preferredBodyTypes",
    "yearMin",
    "yearMax",
    "transmission",
    "maxMileage",
];

export type TemporaryScenarioIntent =
    | "start_or_update"
    | "accept_all"
    | "accept_partial"
    | "discard"
    | "clarify_partial"
    | "none";

function normalized(message: string): string {
    return message.trim().toLocaleLowerCase("th-TH");
}

export function criteriaFromProfile(
    input: RecommendationProfile
): LegacyRecommendationCriteria {
    const profile = adaptRecommendationProfile(input);
    return {
        budgetMin: profile.budgetMin,
        budgetMax: profile.budgetMax,
        preferredBrands: [...profile.preferredBrands],
        avoidBrands: [...profile.avoidBrands],
        preferredBodyTypes: [...profile.preferredBodyTypes],
        yearMin: profile.yearMin,
        yearMax: profile.yearMax,
        transmission: profile.transmission,
        maxMileage: profile.maxMileage,
    };
}

function populated(
    field: keyof LegacyRecommendationCriteria,
    value: LegacyRecommendationCriteria[keyof LegacyRecommendationCriteria]
): boolean {
    return Array.isArray(value)
        ? value.length > 0
        : value !== null && value !== undefined;
}

function same(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

function mergeExplicitCriteria(
    current: LegacyRecommendationCriteria,
    extracted: LegacyRecommendationCriteria
): LegacyRecommendationCriteria {
    const merged = { ...current };
    for (const field of CRITERIA_FIELDS) {
        const value = extracted[field];
        if (populated(field, value)) {
            Object.assign(merged, {
                [field]: Array.isArray(value) ? [...value] : value,
            });
        }
    }
    return merged;
}

function bodyTypesFromMessage(message: string): string[] {
    const text = normalized(message);
    const bodyTypes: string[] = [];
    if (/(suv|เอสยูวี|อเนกประสงค์)/.test(text)) bodyTypes.push("mpv-suv");
    if (/(รถเก๋ง|ซีดาน|sedan)/.test(text)) bodyTypes.push("sedan");
    if (/(แฮตช์แบ็ก|hatchback)/.test(text)) bodyTypes.push("hatchback");
    if (/(รถกระบะ|กระบะ|pickup)/.test(text)) bodyTypes.push("pickup-truck");
    return [...new Set(bodyTypes)];
}

function normalizeExtractedCriteria(
    message: string,
    extracted: LegacyRecommendationCriteria
): LegacyRecommendationCriteria {
    const explicitBodyTypes = bodyTypesFromMessage(message);
    const extractedBodyTypes = extracted.preferredBodyTypes
        .map((value) => bodyTypesFromMessage(value)[0] ?? value)
        .filter(Boolean);
    return {
        ...extracted,
        preferredBodyTypes:
            explicitBodyTypes.length > 0
                ? explicitBodyTypes
                : extractedBodyTypes,
    };
}

function changedFields(
    base: LegacyRecommendationCriteria,
    current: LegacyRecommendationCriteria
): Array<keyof LegacyRecommendationCriteria> {
    return CRITERIA_FIELDS.filter((field) => !same(base[field], current[field]));
}

export function upsertTemporaryScenario(params: {
    profile: RecommendationProfile;
    extractedCriteria: LegacyRecommendationCriteria;
    message: string;
    messageId: string;
    now: string;
    createScenarioId: () => string;
}): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(params.profile);
    const active = profile.activeCycle.temporaryScenario;
    const baseCriteria = active?.baseCriteria ?? criteriaFromProfile(profile);
    const startingCriteria = active?.criteria ?? baseCriteria;
    const criteria = mergeExplicitCriteria(
        startingCriteria,
        normalizeExtractedCriteria(params.message, params.extractedCriteria)
    );

    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            updatedAt: params.now,
            temporaryScenario: {
                scenarioId: active?.scenarioId ?? params.createScenarioId(),
                status: "active",
                baseCriteria,
                criteria,
                changedFields: changedFields(baseCriteria, criteria),
                sourceMessageIds: [
                    ...(active?.sourceMessageIds ?? []),
                    params.messageId,
                ],
                createdAt: active?.createdAt ?? params.now,
                updatedAt: params.now,
            },
        },
    };
}

export function profileWithTemporaryScenario(
    input: RecommendationProfile
): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(input);
    const scenario = profile.activeCycle.temporaryScenario;
    if (!scenario) return profile;

    const replacedFactors = new Set(
        scenario.changedFields.flatMap((field) => {
            if (field === "budgetMin" || field === "budgetMax")
                return ["budget", "price"];
            if (field === "yearMin" || field === "yearMax") return ["year"];
            if (field === "maxMileage") return ["mileage", "maxMileage"];
            if (field === "preferredBrands") return ["brand"];
            if (field === "avoidBrands") return ["avoidBrand"];
            if (field === "preferredBodyTypes")
                return ["bodyType", "preferredBodyTypes"];
            if (field === "transmission") return ["transmission"];
            return [];
        })
    );

    return {
        ...profile,
        ...scenario.criteria,
        activeCycle: {
            ...profile.activeCycle,
            mustHave: profile.activeCycle.mustHave.filter(
                (constraint) => !replacedFactors.has(constraint.factor)
            ),
        },
    };
}

export function attachScenarioSearchProfile(params: {
    mainProfile: RecommendationProfile;
    searchedProfile: RecommendationProfile;
}): CompleteRecommendationProfile {
    const main = adaptRecommendationProfile(params.mainProfile);
    const searched = adaptRecommendationProfile(params.searchedProfile);
    return {
        ...main,
        activeCycle: {
            ...main.activeCycle,
            updatedAt: searched.activeCycle.updatedAt,
            searchSnapshots: searched.activeCycle.searchSnapshots,
        },
    };
}

export function acceptTemporaryScenario(
    input: RecommendationProfile,
    now: string
): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(input);
    const scenario = profile.activeCycle.temporaryScenario;
    if (!scenario) return profile;
    return {
        ...profile,
        ...scenario.criteria,
        activeCycle: {
            ...profile.activeCycle,
            updatedAt: now,
            budget:
                scenario.changedFields.includes("budgetMin") ||
                scenario.changedFields.includes("budgetMax")
                    ? {
                          target: scenario.criteria.budgetMin,
                          maximum: scenario.criteria.budgetMax,
                          currency: "THB",
                          status: "confirmed",
                          evidenceMessageIds: scenario.sourceMessageIds,
                      }
                    : profile.activeCycle.budget,
            temporaryScenario: null,
        },
    };
}

export function acceptTemporaryScenarioPartial(params: {
    profile: RecommendationProfile;
    extractedCriteria: LegacyRecommendationCriteria;
    now: string;
}): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(params.profile);
    const scenario = profile.activeCycle.temporaryScenario;
    if (!scenario) return profile;

    const acceptedFields = CRITERIA_FIELDS.filter((field) =>
        populated(field, params.extractedCriteria[field])
    );
    const committed = { ...criteriaFromProfile(profile) };
    acceptedFields.forEach((field) => {
        Object.assign(committed, { [field]: scenario.criteria[field] });
    });
    const acceptedBudget =
        acceptedFields.includes("budgetMin") ||
        acceptedFields.includes("budgetMax");

    return {
        ...profile,
        ...committed,
        activeCycle: {
            ...profile.activeCycle,
            updatedAt: params.now,
            budget: acceptedBudget
                ? {
                      target: committed.budgetMin,
                      maximum: committed.budgetMax,
                      currency: "THB",
                      status: "confirmed",
                      evidenceMessageIds: scenario.sourceMessageIds,
                  }
                : profile.activeCycle.budget,
            temporaryScenario: null,
        },
    };
}

export function discardTemporaryScenario(
    input: RecommendationProfile,
    now: string
): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(input);
    if (!profile.activeCycle.temporaryScenario) return profile;
    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            updatedAt: now,
            temporaryScenario: null,
        },
    };
}

function formatNumber(value: number): string {
    return new Intl.NumberFormat("th-TH").format(value);
}

function formatBodyType(value: string): string {
    const labels: Record<string, string> = {
        "mpv-suv": "รถ SUV/MPV",
        sedan: "รถเก๋ง",
        hatchback: "รถแฮตช์แบ็ก",
        "pickup-truck": "รถกระบะ",
    };
    return labels[value] ?? value;
}

export function describeTemporaryScenario(
    input: RecommendationProfile
): string {
    const scenario =
        adaptRecommendationProfile(input).activeCycle.temporaryScenario;
    if (!scenario) return "ตัวเลือกที่ลองปรับ";

    const descriptions: string[] = [];
    if (
        scenario.changedFields.includes("budgetMax") &&
        scenario.criteria.budgetMax !== null
    ) {
        descriptions.push(
            `งบไม่เกิน ${formatNumber(scenario.criteria.budgetMax)} บาท`
        );
    }
    if (scenario.changedFields.includes("preferredBodyTypes")) {
        descriptions.push(
            scenario.criteria.preferredBodyTypes.map(formatBodyType).join(", ")
        );
    }
    if (
        scenario.changedFields.includes("yearMin") &&
        scenario.criteria.yearMin !== null
    ) {
        descriptions.push(`ปี ${scenario.criteria.yearMin} ขึ้นไป`);
    }
    if (
        scenario.changedFields.includes("maxMileage") &&
        scenario.criteria.maxMileage !== null
    ) {
        descriptions.push(
            `เลขไมล์ไม่เกิน ${formatNumber(scenario.criteria.maxMileage)} กม.`
        );
    }
    if (
        scenario.changedFields.includes("transmission") &&
        scenario.criteria.transmission
    ) {
        descriptions.push(
            `เกียร์${scenario.criteria.transmission === "auto" ? "ออโต้" : "ธรรมดา"}`
        );
    }
    if (scenario.changedFields.includes("preferredBrands")) {
        descriptions.push(
            `ยี่ห้อ ${scenario.criteria.preferredBrands.join(", ")}`
        );
    }
    return descriptions.join(" และ ") || "ตัวเลือกที่ลองปรับ";
}
