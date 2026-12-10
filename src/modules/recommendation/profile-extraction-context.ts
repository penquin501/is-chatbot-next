import {
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
} from "./profile-types.ts";

const MAX_MESSAGE_CHARS = 12_000;
const MAX_PREVIOUS_QUESTION_CHARS = 2_000;
const MAX_TEXT_CHARS = 500;
const MAX_ITEMS_PER_FIELD = 20;
const MAX_QUESTION_STATE_ENTRIES = 50;

function boundedText(value: string | null): string | null {
    if (value === null || value.length <= MAX_TEXT_CHARS) return value;
    return `${value.slice(0, MAX_TEXT_CHARS)}…`;
}

function boundedMessage(value: string, limit: number): string {
    if (value.length <= limit) return value;

    const marker = "\n[…ข้อความถูกตัดเพื่อจำกัดบริบท…]\n";
    const available = Math.max(0, limit - marker.length);
    const startLength = Math.ceil(available / 2);
    const endLength = Math.floor(available / 2);
    return `${value.slice(0, startLength)}${marker}${value.slice(
        value.length - endLength
    )}`;
}

function compactFacts(
    facts: CompleteRecommendationProfile["activeCycle"]["usageContext"]
) {
    return facts.slice(-MAX_ITEMS_PER_FIELD).map((fact) => ({
        value: fact.value,
        status: fact.status,
        reason: boundedText(fact.reason),
    }));
}

function compactProfile(input: unknown) {
    const profile = adaptRecommendationProfile(input);
    const cycle = profile.activeCycle;

    return {
        criteria: {
            budgetMin: profile.budgetMin,
            budgetMax: profile.budgetMax,
            preferredBrands: profile.preferredBrands,
            avoidBrands: profile.avoidBrands,
            preferredBodyTypes: profile.preferredBodyTypes,
            yearMin: profile.yearMin,
            yearMax: profile.yearMax,
            transmission: profile.transmission,
            maxMileage: profile.maxMileage,
        },
        longTermProfile: {
            usagePatterns: compactFacts(profile.longTermProfile.usagePatterns),
            confirmedPreferences: compactFacts(
                profile.longTermProfile.confirmedPreferences
            ),
            communicationPreferences:
                profile.longTermProfile.communicationPreferences,
        },
        activeCycle: {
            status: cycle.status,
            usageContext: compactFacts(cycle.usageContext),
            budget: cycle.budget,
            mustHave: cycle.mustHave
                .slice(-MAX_ITEMS_PER_FIELD)
                .map(({ factor, expectedValue, status, reason }) => ({
                    factor,
                    expectedValue,
                    status,
                    reason: boundedText(reason),
                })),
            concerns: compactFacts(cycle.concerns),
            preferences: cycle.preferences
                .slice(-MAX_ITEMS_PER_FIELD)
                .map(
                    ({
                        factor,
                        weight,
                        status,
                        reason,
                        model,
                        promptVersion,
                    }) => ({
                        factor,
                        weight,
                        status,
                        reason: boundedText(reason),
                        model,
                        promptVersion,
                    })
                ),
            appearanceFeedback: cycle.appearanceFeedback
                .slice(-MAX_ITEMS_PER_FIELD)
                .map(({ vehicleId, sentiment, reason, status }) => ({
                    vehicleId,
                    sentiment,
                    reason: boundedText(reason),
                    status,
                })),
            pendingNumericClarification: cycle.pendingNumericClarification,
            pendingImportanceClarification:
                cycle.pendingImportanceClarification,
            pendingLongTermPreference: cycle.pendingLongTermPreference,
            temporaryScenario: cycle.temporaryScenario,
            rankingMode: cycle.rankingMode,
            informationStatus: cycle.informationStatus,
        },
    };
}

export function buildProfileExtractionContext(input: {
    messageId: string;
    message: string;
    previousQuestion?: string;
    currentUnderstanding?: unknown;
    questionState?: Record<string, string>;
}) {
    return {
        messageId: input.messageId,
        message: boundedMessage(input.message, MAX_MESSAGE_CHARS),
        previousQuestion: input.previousQuestion
            ? boundedMessage(
                  input.previousQuestion,
                  MAX_PREVIOUS_QUESTION_CHARS
              )
            : null,
        currentUnderstanding: compactProfile(input.currentUnderstanding),
        questionState: Object.fromEntries(
            Object.entries(input.questionState ?? {}).slice(
                -MAX_QUESTION_STATE_ENTRIES
            )
        ),
    };
}
