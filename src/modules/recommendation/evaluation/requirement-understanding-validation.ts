import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import {
    REQUIREMENT_UNDERSTANDING_EVALUATOR_VERSION,
    evaluateRequirementUnderstanding,
    type RequirementObservation,
} from "./requirement-understanding-evaluator.ts";

function perfectObservation(
    profile: (typeof SYNTHETIC_PROFILE_DATASET.profiles)[number]
): RequirementObservation {
    return {
        profileId: profile.id,
        understoodAssertions: [...profile.expectedUnderstanding],
        clarification: {
            asked: profile.expectedQuestions.length > 0,
            count: profile.expectedQuestions.length > 0 ? 1 : 0,
            targetSupported: true,
            resolvedBeforeMutation: true,
        },
        profileMutation: {
            unconfirmedPermanentChanges: 0,
            temporaryScenarioPreserved: null,
            historicalEvidencePreserved: null,
        },
        search: {
            triggered: false,
            userRequested: false,
            criticalAmbiguityRemaining: false,
        },
    };
}

export function buildRequirementEvaluatorValidation(
    generatedAt = new Date().toISOString()
) {
    const selfChecks = SYNTHETIC_PROFILE_DATASET.profiles.map((profile) =>
        evaluateRequirementUnderstanding({
            profile,
            observation: perfectObservation(profile),
        })
    );
    return {
        schemaVersion: "requirement-understanding-evaluator-validation-v1",
        evaluatorVersion: REQUIREMENT_UNDERSTANDING_EVALUATOR_VERSION,
        datasetVersion: SYNTHETIC_PROFILE_DATASET.datasetVersion,
        generatedAt,
        valid: selfChecks.every((result) => result.passed),
        profileCoverage: selfChecks.length,
        dimensions: [
            "fieldUnderstanding",
            "requirementCompleteness",
            "unsupportedAssumptions",
            "clarificationQuality",
            "profileSafety",
            "searchReadiness",
        ],
        experimentStatus: "pending" as const,
        note:
            "This artifact validates evaluator coverage only. It is not a model-performance result.",
    };
}
