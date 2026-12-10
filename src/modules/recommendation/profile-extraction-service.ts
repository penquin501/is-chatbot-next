import { HumanMessage, SystemMessage } from "@langchain/core/messages";

import { PROFILE_EXTRACTION_PROMPT } from "@/lib/recommendation/profile-extraction-prompt";
import { isExplicitSearchWithCurrentProfile } from "@/modules/recommendation/explicit-search-action";
import {
    hasExplicitCoreCriteria,
    recoverExplicitCoreCriteria,
} from "@/modules/recommendation/explicit-core-criteria";
import {
    buildEqualPriceMileagePreferenceProposal,
    isExplicitEqualPriceMileagePreference,
    recoverExplicitRankingPreferences,
} from "@/modules/recommendation/explicit-ranking-preferences";
import {
    validateProfileExtractionProposal,
    type ValidatedProfileExtraction,
} from "@/modules/recommendation/profile-extraction-result.schema";
import { sanitizeModelProposal } from "@/modules/recommendation/profile-extraction-sanitizer";
import {
    adaptRecommendationProfile,
    createDefaultRecommendationProfile,
    type CompleteRecommendationProfile,
} from "@/modules/recommendation/profile-types";
import { buildProfileExtractionContext } from "@/modules/recommendation/profile-extraction-context";
import { runProfileExtractionWithRetry } from "@/modules/recommendation/profile-extraction-retry";
import {
    createRecommendationChatModel,
    resolveRecommendationModelConfig,
} from "@/modules/recommendation/chat-model-factory";

export const PROFILE_EXTRACTION_PROMPT_VERSION = "wp1a-extraction-5-brand-polarity";

type ExtractionInput = {
    messageId: string;
    message: string;
    previousQuestion?: string;
    currentUnderstanding?: unknown;
    questionState?: Record<string, string>;
};

type ModelLike = {
    invoke(messages: Array<SystemMessage | HumanMessage>): Promise<{
        content: unknown;
    }>;
};

export type ProfileExtractionResult = {
    proposal: ValidatedProfileExtraction;
    legacyProfile: CompleteRecommendationProfile;
    model: string;
    promptVersion: string;
};

function buildSearchNowProposal(
    currentProfile: CompleteRecommendationProfile
): ValidatedProfileExtraction {
    return validateProfileExtractionProposal("", {
        conversationAction: "search_now",
        changes: [],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria: {
            budgetMin: currentProfile.budgetMin,
            budgetMax: currentProfile.budgetMax,
            preferredBrands: currentProfile.preferredBrands,
            avoidBrands: currentProfile.avoidBrands,
            preferredBodyTypes: currentProfile.preferredBodyTypes,
            yearMin: currentProfile.yearMin,
            yearMax: currentProfile.yearMax,
            transmission: currentProfile.transmission,
            maxMileage: currentProfile.maxMileage,
        },
    });
}

function contentToText(content: unknown): string {
    if (typeof content === "string") return content;

    if (Array.isArray(content)) {
        return content
            .map((part) => {
                if (
                    typeof part === "object" &&
                    part !== null &&
                    "text" in part &&
                    typeof part.text === "string"
                ) {
                    return part.text;
                }
                return "";
            })
            .join("");
    }

    return "";
}

function parseJsonResponse(content: unknown): unknown {
    const text = contentToText(content)
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");

    if (!text) throw new Error("profile extraction returned empty content");
    return JSON.parse(text);
}

function buildLegacyProfile(
    proposal: ValidatedProfileExtraction
): CompleteRecommendationProfile {
    return {
        ...createDefaultRecommendationProfile(),
        ...proposal.legacyCriteria,
    };
}

function buildSafeInterpretationClarification(
    message: string
): ValidatedProfileExtraction {
    const evidenceText = message.trim();
    return validateProfileExtractionProposal(message, {
        conversationAction: "no_change",
        scenarioIntent: "clarify_partial",
        clarification: {
            topic: "scenario_action",
            evidenceText,
            reason: "โมเดลยังแยกไม่ชัดว่าเป็นการแก้ข้อมูลหลักหรือทดลองชั่วคราว",
        },
        changes: [],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        importanceRelation: null,
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria: {
            budgetMin: null,
            budgetMax: null,
            preferredBrands: [],
            avoidBrands: [],
            preferredBodyTypes: [],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
    });
}

export async function extractProfileProposal(
    input: ExtractionInput,
    dependencies: {
        model?: ModelLike;
        modelName?: string;
    } = {}
): Promise<ProfileExtractionResult> {
    const currentProfile = adaptRecommendationProfile(
        input.currentUnderstanding
    );

    // A clear action-only request must not depend on another model extraction.
    // Reuse only the already persisted profile; do not accept new inferred facts.
    if (isExplicitSearchWithCurrentProfile(input.message)) {
        const proposal = buildSearchNowProposal(currentProfile);
        return {
            proposal,
            legacyProfile: buildLegacyProfile(proposal),
            model: "deterministic-current-profile",
            promptVersion: PROFILE_EXTRACTION_PROMPT_VERSION,
        };
    }

    if (
        isExplicitEqualPriceMileagePreference(input.message) &&
        !hasExplicitCoreCriteria(input.message)
    ) {
        const proposal = validateProfileExtractionProposal(
            input.message,
            buildEqualPriceMileagePreferenceProposal(input.message, {
                budgetMin: currentProfile.budgetMin,
                budgetMax: currentProfile.budgetMax,
                preferredBrands: currentProfile.preferredBrands,
                avoidBrands: currentProfile.avoidBrands,
                preferredBodyTypes: currentProfile.preferredBodyTypes,
                yearMin: currentProfile.yearMin,
                yearMax: currentProfile.yearMax,
                transmission: currentProfile.transmission,
                maxMileage: currentProfile.maxMileage,
            })
        );
        return {
            proposal,
            legacyProfile: buildLegacyProfile(proposal),
            model: "deterministic-explicit-preference",
            promptVersion: PROFILE_EXTRACTION_PROMPT_VERSION,
        };
    }

    const modelName =
        dependencies.modelName ??
        resolveRecommendationModelConfig("profile").model;
    const model =
        dependencies.model ??
        createRecommendationChatModel("profile", {
            temperature: 0,
        });

    const context = buildProfileExtractionContext(input);

    const messages = [
        new SystemMessage(PROFILE_EXTRACTION_PROMPT),
        new HumanMessage(JSON.stringify(context)),
    ];
    const validateModelResponse = (content: unknown) =>
        validateProfileExtractionProposal(
            input.message,
            recoverExplicitRankingPreferences(
                input.message,
                recoverExplicitCoreCriteria(
                    input.message,
                    sanitizeModelProposal(
                        input.message,
                        parseJsonResponse(content)
                    )
                )
            ),
            {
                allowedLongTermPreferences:
                    currentProfile.longTermProfile.confirmedPreferences.map(
                        (preference) => preference.value
                    ),
                requireImportanceRelation: true,
                requireInterpretationContract: true,
            }
        );

    const proposal = await runProfileExtractionWithRetry({
        attempt: async (isRetry) => {
            const aiResponse = await model.invoke(
                isRetry
                    ? [
                          ...messages,
                          new HumanMessage(
                              "Return the complete JSON again. scenarioIntent and clarification are required. Re-evaluate whether this changes the main profile or only explores a temporary scenario."
                          ),
                      ]
                    : messages
            );
            return validateModelResponse(aiResponse.content);
        },
        fallback: () => buildSafeInterpretationClarification(input.message),
    });

    return {
        proposal,
        legacyProfile: buildLegacyProfile(proposal),
        model: modelName,
        promptVersion: PROFILE_EXTRACTION_PROMPT_VERSION,
    };
}
