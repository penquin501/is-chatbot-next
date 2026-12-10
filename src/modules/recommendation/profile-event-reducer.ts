import {
    adaptRecommendationProfile,
    type AppearanceFeedback,
    type CompleteRecommendationProfile,
    type ProfileFact,
    type ProfileRevision,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import type { ValidatedProfileExtraction } from "./profile-extraction-result.schema.ts";
import {
    normalizeBodyType,
    normalizeBrand,
    normalizeBudget,
    normalizeMileage,
    normalizeTransmission,
    normalizeYear,
} from "./profile-normalizer.ts";

type ProfileChange = ValidatedProfileExtraction["changes"][number];

export type ProfileEventContext = {
    messageId: string;
    now: string;
    model: string;
    promptVersion: string;
};

const ARRAY_FIELDS = [
    "preferredBrands",
    "avoidBrands",
    "preferredBodyTypes",
] as const;

const SCALAR_FIELDS = [
    "budgetMin",
    "budgetMax",
    "yearMin",
    "yearMax",
    "transmission",
    "maxMileage",
] as const;

function values(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [value];
}

function normalizeArrayValue(field: string, value: unknown): string[] {
    if (field === "preferredBodyTypes") {
        return values(value)
            .filter((item): item is string => typeof item === "string")
            .map(normalizeBodyType)
            .filter(
                (item): item is NonNullable<typeof item> => item !== null
            );
    }

    return values(value)
        .filter((item): item is string => typeof item === "string")
        .map(normalizeBrand)
        .filter(Boolean);
}

function normalizeScalarValue(field: string, value: unknown): unknown {
    if (field === "transmission") {
        return typeof value === "string" ? normalizeTransmission(value) : null;
    }
    if (field === "yearMin" || field === "yearMax") {
        return typeof value === "string" || typeof value === "number"
            ? normalizeYear(value)
            : null;
    }
    if (field === "maxMileage") {
        return typeof value === "string" || typeof value === "number"
            ? normalizeMileage(value)
            : null;
    }
    return typeof value === "string" || typeof value === "number"
        ? normalizeBudget(value)
        : null;
}

function sameValue(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

function removeStrings(current: string[], removed: string[]): string[] {
    const rejected = new Set(removed.map((item) => item.toLocaleLowerCase("th-TH")));
    return current.filter(
        (item) => !rejected.has(item.toLocaleLowerCase("th-TH"))
    );
}

function addStrings(current: string[], added: string[]): string[] {
    const result = [...current];
    const known = new Set(current.map((item) => item.toLocaleLowerCase("th-TH")));
    added.forEach((item) => {
        const key = item.toLocaleLowerCase("th-TH");
        if (!known.has(key)) {
            known.add(key);
            result.push(item);
        }
    });
    return result;
}

function factValues(value: unknown): string[] {
    return values(value).filter(
        (item): item is string => typeof item === "string" && item.trim() !== ""
    );
}

function appearanceFeedbackValue(
    value: unknown,
    change: ProfileChange,
    context: ProfileEventContext,
    profile: CompleteRecommendationProfile
): AppearanceFeedback | null {
    if (typeof value !== "object" || value === null || Array.isArray(value))
        return null;

    const record = value as Record<string, unknown>;
    const vehicleId =
        typeof record.vehicleId === "string" ? record.vehicleId.trim() : "";
    const sentiment = record.sentiment;
    const reason =
        typeof record.reason === "string" && record.reason.trim() !== ""
            ? record.reason.trim()
            : null;
    const knownVehicle = profile.activeCycle.searchSnapshots.some((snapshot) =>
        snapshot.candidates.some(
            (candidate) => candidate.vehicleId === vehicleId
        )
    );

    if (
        !vehicleId ||
        !knownVehicle ||
        (sentiment !== "liked" && sentiment !== "disliked")
    ) {
        return null;
    }

    return {
        vehicleId,
        sentiment,
        reason,
        status: change.source,
        evidenceMessageIds: [context.messageId],
    };
}

function removeFacts(current: ProfileFact[], removed: string[]): ProfileFact[] {
    const rejected = new Set(
        removed.map((item) => item.trim().toLocaleLowerCase("th-TH"))
    );
    return current.filter(
        (item) => !rejected.has(item.value.trim().toLocaleLowerCase("th-TH"))
    );
}

function normalizeRemainingPreferenceWeights<
    T extends { weight: number | null }
>(preferences: T[]): T[] {
    if (preferences.some((item) => item.weight === null)) return preferences;
    const total = preferences.reduce((sum, item) => sum + (item.weight ?? 0), 0);
    if (total <= 0) return preferences.map((item) => ({ ...item, weight: null }));
    return preferences.map((item) => ({
        ...item,
        weight: (item.weight ?? 0) / total,
    }));
}

function revision(
    change: ProfileChange,
    previousValue: unknown,
    nextValue: unknown,
    context: ProfileEventContext
): ProfileRevision {
    return {
        operation: change.operation,
        field: change.field,
        previousValue,
        value: nextValue,
        status: change.operation === "reject" ? "rejected" : change.source,
        evidence: { messageId: context.messageId, text: change.evidenceText },
        reason: change.reason,
        model: context.model,
        promptVersion: context.promptVersion,
        occurredAt: context.now,
    };
}

function applyLegacyChange(
    profile: CompleteRecommendationProfile,
    change: ProfileChange
): { profile: CompleteRecommendationProfile; previousValue: unknown; nextValue: unknown } | null {
    if ((ARRAY_FIELDS as readonly string[]).includes(change.field)) {
        const field = change.field as (typeof ARRAY_FIELDS)[number];
        const previousValue = [...profile[field]];
        const normalized = normalizeArrayValue(field, change.value);
        const normalizedPrevious = normalizeArrayValue(
            field,
            change.previousValue
        );
        const removalTarget =
            change.previousValue === null ? normalized : normalizedPrevious;
        const nextValue =
            change.operation === "remove" || change.operation === "reject"
                ? removeStrings(previousValue, removalTarget)
                : change.operation === "update"
                  ? change.previousValue === null
                      ? normalized
                      : addStrings(
                            removeStrings(previousValue, normalizedPrevious),
                            normalized
                        )
                  : addStrings(previousValue, normalized);

        if (sameValue(previousValue, nextValue)) return null;
        return { profile: { ...profile, [field]: nextValue }, previousValue, nextValue };
    }

    if ((SCALAR_FIELDS as readonly string[]).includes(change.field)) {
        const field = change.field as (typeof SCALAR_FIELDS)[number];
        const previousValue = profile[field];
        const normalized = normalizeScalarValue(field, change.value);
        const normalizedPrevious = normalizeScalarValue(
            field,
            change.previousValue
        );
        const removalTarget =
            change.previousValue === null ? normalized : normalizedPrevious;
        const nextValue =
            change.operation === "remove" || change.operation === "reject"
                ? removalTarget === null || sameValue(previousValue, removalTarget)
                    ? null
                    : previousValue
                : normalized;

        if (sameValue(previousValue, nextValue)) return null;
        return { profile: { ...profile, [field]: nextValue }, previousValue, nextValue };
    }

    return null;
}

function applyScopedChange(
    profile: CompleteRecommendationProfile,
    change: ProfileChange,
    context: ProfileEventContext
): { profile: CompleteRecommendationProfile; previousValue: unknown; nextValue: unknown } | null {
    if (change.field === "usageContext" || change.field === "concerns") {
        const field = change.field;
        const previousValue = profile.activeCycle[field];
        if (
            change.operation !== "remove" &&
            change.operation !== "reject" &&
            change.operation !== "update"
        ) return null;
        const removed =
            change.operation === "update" && change.previousValue !== null
                ? factValues(change.previousValue)
                : change.previousValue !== null
                  ? factValues(change.previousValue)
                  : factValues(change.value);
        const nextValue = removeFacts(previousValue, removed);
        if (sameValue(previousValue, nextValue)) return null;
        return {
            profile: {
                ...profile,
                activeCycle: { ...profile.activeCycle, [field]: nextValue },
            },
            previousValue,
            nextValue,
        };
    }

    if (change.field === "mustHave") {
        const previousValue = profile.activeCycle.mustHave;
        if (change.operation !== "remove" && change.operation !== "reject") return null;
        const removed = new Set(
            factValues(
                change.previousValue === null ? change.value : change.previousValue
            ).map((item) => item.toLocaleLowerCase("th-TH"))
        );
        const nextValue = previousValue.filter(
            (item) => !removed.has(item.factor.toLocaleLowerCase("th-TH"))
        );
        if (sameValue(previousValue, nextValue)) return null;
        return {
            profile: {
                ...profile,
                activeCycle: {
                    ...profile.activeCycle,
                    mustHave: nextValue,
                },
            },
            previousValue,
            nextValue,
        };
    }

    if (change.field === "preferences") {
        const previousValue = profile.activeCycle.preferences;
        if (change.operation !== "remove" && change.operation !== "reject") return null;
        const removed = new Set(
            factValues(
                change.previousValue === null ? change.value : change.previousValue
            ).map((item) => item.toLocaleLowerCase("th-TH"))
        );
        const nextValue = normalizeRemainingPreferenceWeights(
            previousValue.filter(
                (item) => !removed.has(item.factor.toLocaleLowerCase("th-TH"))
            )
        );
        if (sameValue(previousValue, nextValue)) return null;
        return {
            profile: {
                ...profile,
                activeCycle: {
                    ...profile.activeCycle,
                    preferences: nextValue,
                    rankingMode:
                        nextValue.length === 0
                            ? "comparison_only"
                            : profile.activeCycle.rankingMode,
                },
            },
            previousValue,
            nextValue,
        };
    }

    if (change.field === "appearanceFeedback") {
        const previousValue = profile.activeCycle.appearanceFeedback;
        const parsed = appearanceFeedbackValue(
            change.value,
            change,
            context,
            profile
        );
        const previousVehicleId =
            typeof change.previousValue === "object" &&
            change.previousValue !== null &&
            !Array.isArray(change.previousValue) &&
            typeof (change.previousValue as Record<string, unknown>)
                .vehicleId === "string"
                ? (
                      change.previousValue as Record<string, unknown>
                  ).vehicleId as string
                : parsed?.vehicleId ?? null;

        let nextValue = previousValue;
        if (change.operation === "remove" || change.operation === "reject") {
            if (!previousVehicleId) return null;
            nextValue = previousValue.filter(
                (item) => item.vehicleId !== previousVehicleId
            );
        } else {
            if (!parsed) return null;
            nextValue = [
                ...previousValue.filter(
                    (item) => item.vehicleId !== parsed.vehicleId
                ),
                parsed,
            ];
        }

        if (sameValue(previousValue, nextValue)) return null;
        return {
            profile: {
                ...profile,
                activeCycle: {
                    ...profile.activeCycle,
                    appearanceFeedback: nextValue,
                },
            },
            previousValue,
            nextValue,
        };
    }

    if (change.field === "confirmedPreferences") {
        if (change.source === "inferred") return null;
        const previousValue = profile.longTermProfile.confirmedPreferences;
        const changedValues = factValues(change.value);
        const removedValues = factValues(
            change.previousValue === null ? change.value : change.previousValue
        );
        const nextValue =
            change.operation === "remove" || change.operation === "reject"
                ? removeFacts(previousValue, removedValues)
                : change.operation === "update"
                  ? changedValues.map((value) => ({
                        value,
                        status: "explicit" as const,
                        evidence: [
                            { messageId: context.messageId, text: change.evidenceText },
                        ],
                        reason: change.reason,
                    }))
                  : [
                        ...previousValue,
                        ...changedValues
                            .filter(
                                (value) =>
                                    !previousValue.some(
                                        (item) =>
                                            item.value.toLocaleLowerCase("th-TH") ===
                                            value.toLocaleLowerCase("th-TH")
                                    )
                            )
                            .map((value) => ({
                                value,
                                status: "explicit" as const,
                                evidence: [
                                    {
                                        messageId: context.messageId,
                                        text: change.evidenceText,
                                    },
                                ],
                                reason: change.reason,
                            })),
                    ];
        if (sameValue(previousValue, nextValue)) return null;
        return {
            profile: {
                ...profile,
                longTermProfile: {
                    ...profile.longTermProfile,
                    confirmedPreferences: nextValue,
                },
            },
            previousValue,
            nextValue,
        };
    }

    return null;
}

export function reduceProfileChangeEvents(
    input: RecommendationProfile,
    changes: ValidatedProfileExtraction["changes"],
    context: ProfileEventContext
): CompleteRecommendationProfile {
    let profile = adaptRecommendationProfile(input);
    const revisions: ProfileRevision[] = [];

    for (const change of changes) {
        if (
            change.source === "explicit" &&
            profile.activeCycle.wishlistSoftPreferenceFields.some(
                (field) => field === change.field
            )
        ) {
            profile = {
                ...profile,
                activeCycle: {
                    ...profile.activeCycle,
                    wishlistSoftPreferenceFields:
                        profile.activeCycle.wishlistSoftPreferenceFields.filter(
                            (field) => field !== change.field
                        ),
                },
            };
        }
        const result =
            applyLegacyChange(profile, change) ??
            applyScopedChange(profile, change, context);
        if (!result) continue;
        profile = result.profile;
        revisions.push(
            revision(change, result.previousValue, result.nextValue, context)
        );
    }

    if (revisions.length === 0) return profile;
    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            updatedAt: context.now,
            revisions: [...profile.activeCycle.revisions, ...revisions],
        },
    };
}
