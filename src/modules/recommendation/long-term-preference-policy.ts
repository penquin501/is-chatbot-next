import {
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import type { ValidatedProfileExtraction } from "./profile-extraction-result.schema.ts";

export const LONG_TERM_PREFERENCE_QUESTION_KEY =
    "long_term_preference_opt_in";

type Action = ValidatedProfileExtraction["longTermPreferenceAction"];

function normalized(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("th-TH");
}

function existingPreference(
    profile: CompleteRecommendationProfile,
    value: string
) {
    return profile.longTermProfile.confirmedPreferences.find(
        (item) => normalized(item.value) === normalized(value)
    );
}

export function applyLongTermPreferenceAction(params: {
    profile: RecommendationProfile;
    action: Action;
    messageId: string;
    now: string;
    model: string;
    promptVersion: string;
    conversationAction: ValidatedProfileExtraction["conversationAction"];
}): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(params.profile);
    const action = params.action;
    if (
        !action &&
        params.conversationAction === "skip" &&
        profile.activeCycle.pendingLongTermPreference
    ) {
        return {
            ...profile,
            activeCycle: {
                ...profile.activeCycle,
                pendingLongTermPreference: null,
                questionState: {
                    ...profile.activeCycle.questionState,
                    [LONG_TERM_PREFERENCE_QUESTION_KEY]: "skipped",
                },
            },
        };
    }
    if (!action || action.action === "suggest") return profile;

    const pending = profile.activeCycle.pendingLongTermPreference;
    const existing = existingPreference(profile, action.value);
    if (!existing || !pending || normalized(pending) !== normalized(action.value))
        return profile;

    const questionState = {
        ...profile.activeCycle.questionState,
        [LONG_TERM_PREFERENCE_QUESTION_KEY]:
            action.action === "skip" ? "skipped" as const : "answered" as const,
    };
    const baseCycle = {
        ...profile.activeCycle,
        updatedAt: params.now,
        pendingLongTermPreference: null,
        questionState,
    };

    if (action.action === "accept") {
        const preferences = profile.activeCycle.preferences.some(
            (item) => normalized(item.factor) === normalized(existing.value)
        )
            ? profile.activeCycle.preferences
            : [
                  ...profile.activeCycle.preferences,
                  {
                      factor: existing.value,
                      weight: null,
                      status: "confirmed" as const,
                      evidenceMessageIds: [params.messageId],
                      reason: action.reason,
                      model: params.model,
                      promptVersion: params.promptVersion,
                      calculatedAt: params.now,
                  },
              ];
        return {
            ...profile,
            activeCycle: { ...baseCycle, preferences },
        };
    }

    if (action.action === "delete") {
        return {
            ...profile,
            longTermProfile: {
                ...profile.longTermProfile,
                confirmedPreferences:
                    profile.longTermProfile.confirmedPreferences.filter(
                        (item) =>
                            normalized(item.value) !== normalized(existing.value)
                    ),
            },
            activeCycle: baseCycle,
        };
    }

    return { ...profile, activeCycle: baseCycle };
}

export function planLongTermPreferenceQuestion(params: {
    profile: RecommendationProfile;
    action: Action;
    conversationAction: ValidatedProfileExtraction["conversationAction"];
}): {
    profile: CompleteRecommendationProfile;
    deterministicQuestion: string | null;
} {
    const profile = adaptRecommendationProfile(params.profile);
    const action = params.action;
    const state =
        profile.activeCycle.questionState[LONG_TERM_PREFERENCE_QUESTION_KEY];
    if (
        params.conversationAction === "search_now" ||
        !action ||
        action.action !== "suggest" ||
        profile.cycleHistory.length === 0 ||
        state !== undefined ||
        !existingPreference(profile, action.value)
    ) {
        return { profile, deterministicQuestion: null };
    }

    return {
        profile: {
            ...profile,
            activeCycle: {
                ...profile.activeCycle,
                pendingLongTermPreference: action.value,
                questionState: {
                    ...profile.activeCycle.questionState,
                    [LONG_TERM_PREFERENCE_QUESTION_KEY]: "asked",
                },
            },
        },
        deterministicQuestion:
            `ครั้งก่อนคุณเคยบอกไว้ว่า “${action.value}” ` +
            "ครั้งนี้ยังอยากให้ผมใช้เรื่องนี้ช่วยเลือกด้วยไหมครับ?",
    };
}
