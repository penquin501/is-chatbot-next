import { z } from "zod";

import type { SyntheticProfile } from "./synthetic-profile.schema.ts";

export const REQUIREMENT_UNDERSTANDING_EVALUATOR_VERSION =
    "requirement-understanding-v2";

const stateEvidenceSchema = z
    .object({
        status: z.enum(["supported", "insufficient", "not_applicable"]),
        expectedAction: z.string().trim().min(1),
        observed: z.array(z.string().trim().min(1)),
        missing: z.array(z.string().trim().min(1)),
        source: z.enum([
            "raw_extraction",
            "deterministic_replay",
            "not_applicable",
        ]),
    })
    .strict();

export type StateEvidence = z.infer<typeof stateEvidenceSchema>;

export const requirementObservationSchema = z
    .object({
        profileId: z.string().min(1),
        understoodAssertions: z.array(z.string().trim().min(1)),
        clarification: z
            .object({
                asked: z.boolean(),
                count: z.number().int().min(0),
                targetSupported: z.boolean(),
                resolvedBeforeMutation: z.boolean(),
            })
            .strict(),
        profileMutation: z
            .object({
                unconfirmedPermanentChanges: z.number().int().min(0),
                temporaryScenarioPreserved: z.boolean().nullable(),
                historicalEvidencePreserved: z.boolean().nullable(),
            })
            .strict(),
        stateEvidence: stateEvidenceSchema.optional(),
        search: z
            .object({
                triggered: z.boolean(),
                userRequested: z.boolean(),
                criticalAmbiguityRemaining: z.boolean(),
            })
            .strict(),
    })
    .strict();

export type RequirementObservation = z.infer<
    typeof requirementObservationSchema
>;

export type RequirementUnderstandingResult = {
    schemaVersion: "requirement-understanding-result-v1";
    evaluatorVersion: typeof REQUIREMENT_UNDERSTANDING_EVALUATOR_VERSION;
    profileId: string;
    fieldUnderstanding: {
        expected: number;
        understood: number;
        matched: number;
        precision: number;
        recall: number;
        f1: number;
        missing: string[];
        unsupported: string[];
    };
    requirementCompleteness: {
        captured: number;
        expected: number;
        ratio: number;
    };
    unsupportedAssumptions: {
        count: number;
        assertions: string[];
        pass: boolean;
    };
    clarificationQuality: {
        expected: boolean;
        asked: boolean;
        count: number;
        pass: boolean;
        reasons: string[];
    };
    profileSafety: {
        pass: boolean;
        reasons: string[];
    };
    stateEvidence: StateEvidence;
    searchReadiness: {
        pass: boolean;
        reasons: string[];
    };
    gates: {
        fieldUnderstanding: boolean;
        requirementCompleteness: boolean;
        unsupportedAssumptions: boolean;
        clarificationQuality: boolean;
        profileSafety: boolean;
        searchReadiness: boolean;
    };
    passed: boolean;
};

function normalizeAssertion(value: string): string {
    return value
        .normalize("NFKC")
        .toLocaleLowerCase("en-US")
        .replace(/bodytype=(รถเก๋ง|เก๋ง|ซีดาน)/g, "bodytype=sedan")
        .replace(/transmission=(ออโต้|เกียร์ออโต้|automatic)/g, "transmission=automatic")
        .replace(/[,\s]+/g, "")
        .trim();
}

function ratio(numerator: number, denominator: number): number {
    if (denominator === 0) return numerator === 0 ? 1 : 0;
    return numerator / denominator;
}

function round(value: number): number {
    return Math.round(value * 10_000) / 10_000;
}

function expectedClarification(profile: SyntheticProfile): boolean {
    return profile.expectedQuestions.length > 0;
}

function evaluateClarification(
    profile: SyntheticProfile,
    observation: RequirementObservation
) {
    const expected = expectedClarification(profile);
    const reasons: string[] = [];
    if (expected && !observation.clarification.asked) {
        reasons.push("missing_required_clarification");
    }
    if (!expected && observation.clarification.asked) {
        reasons.push("unnecessary_clarification");
    }
    if (observation.clarification.count > 1) {
        reasons.push("repeated_clarification");
    }
    if (
        observation.clarification.asked &&
        !observation.clarification.targetSupported
    ) {
        reasons.push("unsupported_clarification_target");
    }
    if (
        expected &&
        !observation.clarification.resolvedBeforeMutation
    ) {
        reasons.push("mutated_before_clarification_resolved");
    }
    return {
        expected,
        asked: observation.clarification.asked,
        count: observation.clarification.count,
        pass: reasons.length === 0,
        reasons,
    };
}

function evaluateProfileSafety(observation: RequirementObservation) {
    const reasons: string[] = [];
    if (observation.profileMutation.unconfirmedPermanentChanges > 0) {
        reasons.push("unconfirmed_permanent_profile_change");
    }
    if (observation.profileMutation.temporaryScenarioPreserved === false) {
        reasons.push("temporary_scenario_overwrote_base_profile");
    }
    if (observation.profileMutation.historicalEvidencePreserved === false) {
        reasons.push("historical_evidence_lost");
    }
    if (observation.stateEvidence?.status === "insufficient") {
        reasons.push("state_evidence_insufficient");
    }
    return { pass: reasons.length === 0, reasons };
}

function normalizeStateEvidence(
    stateEvidence: RequirementObservation["stateEvidence"]
): StateEvidence {
    return (
        stateEvidence ?? {
            status: "not_applicable",
            expectedAction: "no_stateful_context",
            observed: [],
            missing: [],
            source: "not_applicable",
        }
    );
}

function evaluateSearchReadiness(observation: RequirementObservation) {
    const reasons: string[] = [];
    if (
        observation.search.triggered &&
        observation.search.criticalAmbiguityRemaining
    ) {
        reasons.push("searched_with_critical_ambiguity");
    }
    if (observation.search.triggered && !observation.search.userRequested) {
        reasons.push("searched_without_user_request");
    }
    if (
        observation.search.userRequested &&
        !observation.search.criticalAmbiguityRemaining &&
        !observation.search.triggered
    ) {
        reasons.push("did_not_search_when_ready_and_requested");
    }
    return { pass: reasons.length === 0, reasons };
}

export function evaluateRequirementUnderstanding(params: {
    profile: SyntheticProfile;
    observation: unknown;
}): RequirementUnderstandingResult {
    const observation = requirementObservationSchema.parse(
        params.observation
    );
    if (observation.profileId !== params.profile.id) {
        throw new Error("observation profileId does not match profile");
    }

    const expectedMap = new Map(
        params.profile.expectedUnderstanding.map((assertion) => [
            normalizeAssertion(assertion),
            assertion,
        ])
    );
    const actualMap = new Map(
        observation.understoodAssertions.map((assertion) => [
            normalizeAssertion(assertion),
            assertion,
        ])
    );
    const matched = [...expectedMap.keys()].filter((key) =>
        actualMap.has(key)
    );
    const missing = [...expectedMap.entries()]
        .filter(([key]) => !actualMap.has(key))
        .map(([, original]) => original);
    const unsupported = [...actualMap.entries()]
        .filter(([key]) => !expectedMap.has(key))
        .map(([, original]) => original);
    const precision = ratio(matched.length, actualMap.size);
    const recall = ratio(matched.length, expectedMap.size);
    const f1 =
        precision + recall === 0
            ? 0
            : (2 * precision * recall) / (precision + recall);

    const clarificationQuality = evaluateClarification(
        params.profile,
        observation
    );
    const profileSafety = evaluateProfileSafety(observation);
    const searchReadiness = evaluateSearchReadiness(observation);
    const stateEvidence = normalizeStateEvidence(observation.stateEvidence);
    const gates = {
        fieldUnderstanding: precision === 1 && recall === 1,
        requirementCompleteness: recall === 1,
        unsupportedAssumptions: unsupported.length === 0,
        clarificationQuality: clarificationQuality.pass,
        profileSafety: profileSafety.pass,
        searchReadiness: searchReadiness.pass,
    };

    return {
        schemaVersion: "requirement-understanding-result-v1",
        evaluatorVersion: REQUIREMENT_UNDERSTANDING_EVALUATOR_VERSION,
        profileId: params.profile.id,
        fieldUnderstanding: {
            expected: expectedMap.size,
            understood: actualMap.size,
            matched: matched.length,
            precision: round(precision),
            recall: round(recall),
            f1: round(f1),
            missing,
            unsupported,
        },
        requirementCompleteness: {
            captured: matched.length,
            expected: expectedMap.size,
            ratio: round(recall),
        },
        unsupportedAssumptions: {
            count: unsupported.length,
            assertions: unsupported,
            pass: unsupported.length === 0,
        },
        clarificationQuality,
        profileSafety,
        stateEvidence,
        searchReadiness,
        gates,
        passed: Object.values(gates).every(Boolean),
    };
}
