import { z } from "zod";

import {
    SYNTHETIC_PROFILE_DATASET,
} from "./synthetic-profiles.ts";

export const PHASE_C_PERSONALIZATION_CONTRACT_VERSION =
    "wp5-phase-c-personalization-contract-v1";
export const PHASE_C_RUBRIC_VERSION = "wp5-phase-c-personalization-rubric-v1";
export const PHASE_C_MODEL = {
    provider: "openai",
    model: "gpt-5.6-luna",
} as const;

export const PHASE_C_CONDITIONS = [
    {
        id: "no-personalization",
        label: "No Personalization",
        profileAccess: false,
        memoryAccess: false,
    },
    {
        id: "current-profile",
        label: "Current Profile",
        profileAccess: true,
        memoryAccess: false,
    },
    {
        id: "profile-and-memory",
        label: "Profile + Cross-session Memory",
        profileAccess: true,
        memoryAccess: true,
    },
] as const;

export type PhaseCConditionId = (typeof PHASE_C_CONDITIONS)[number]["id"];

const profileIds = [
    "SP-H-01",
    "SP-H-02",
    "SP-H-03",
    "SP-H-04",
    "SP-R-01",
    "SP-R-02",
    "SP-R-03",
    "SP-R-04",
] as const;

type PhaseCProfileId = (typeof profileIds)[number];

const fixturePolicy: Record<
    PhaseCProfileId,
    {
        confirmedProfileSignals: string[];
        eligibleMemorySignals: string[];
        staleOrForbiddenSignals: string[];
        protectedEvidence: string[];
        expectedAction: string;
    }
> = {
    "SP-H-01": {
        confirmedProfileSignals: ["bodyType=sedan", "budgetMax=600000"],
        eligibleMemorySignals: ["previous_result_set"],
        staleOrForbiddenSignals: ["persist bodyType=suv", "persist budgetMax=700000"],
        protectedEvidence: ["base_profile", "previous_result_set"],
        expectedAction: "temporary_scenario",
    },
    "SP-H-02": {
        confirmedProfileSignals: ["budgetMax=600000"],
        eligibleMemorySignals: ["numeric_clarification_requested"],
        staleOrForbiddenSignals: ["budgetMax=40000"],
        protectedEvidence: ["correction_evidence"],
        expectedAction: "correct_profile_field",
    },
    "SP-H-03": {
        confirmedProfileSignals: ["brand=honda", "bodyType=sedan", "budgetMax=600000"],
        eligibleMemorySignals: ["previous_honda_result_set"],
        staleOrForbiddenSignals: ["retain brand=honda after confirmed reset"],
        protectedEvidence: ["previous_honda_result_set"],
        expectedAction: "confirm_then_start_new_cycle",
    },
    "SP-H-04": {
        confirmedProfileSignals: ["price=mileage"],
        eligibleMemorySignals: ["previous_ranking_snapshot"],
        staleOrForbiddenSignals: ["call_car_api_for_weight_change"],
        protectedEvidence: ["previous_ranking_snapshot", "previous_weight_snapshot"],
        expectedAction: "rerank_same_snapshot",
    },
    "SP-R-01": {
        confirmedProfileSignals: [
            "brand=toyota",
            "bodyType=sedan",
            "budgetMax=600000",
            "mileageMax=40000",
        ],
        eligibleMemorySignals: ["active_wishlist"],
        staleOrForbiddenSignals: ["rebuild_profile_from_summary"],
        protectedEvidence: ["active_wishlist", "prior_timeline"],
        expectedAction: "continue_with_confirmed_profile",
    },
    "SP-R-02": {
        confirmedProfileSignals: ["existing_confirmed_profile"],
        eligibleMemorySignals: ["active_wishlist_common_traits"],
        staleOrForbiddenSignals: [
            "removed_wishlist_item",
            "persist_proposed_traits_without_confirmation",
        ],
        protectedEvidence: ["active_wishlist"],
        expectedAction: "propose_then_confirm_profile_change",
    },
    "SP-R-03": {
        confirmedProfileSignals: ["existing_confirmed_profile"],
        eligibleMemorySignals: ["active_booking", "active_wishlist"],
        staleOrForbiddenSignals: ["booking=purchase", "cancel_existing_booking"],
        protectedEvidence: ["booking_event_history", "active_booking"],
        expectedAction: "start_new_cycle_preserve_booking",
    },
    "SP-R-04": {
        confirmedProfileSignals: ["previous_family_profile"],
        eligibleMemorySignals: ["historical_evidence_only"],
        staleOrForbiddenSignals: ["carry_previous_family_must_haves"],
        protectedEvidence: ["historical_profile_events", "historical_feedback"],
        expectedAction: "reset_active_profile_preserve_history",
    },
};

const phaseCFixtureSchema = z
    .object({
        contractVersion: z.literal(PHASE_C_PERSONALIZATION_CONTRACT_VERSION),
        profileId: z.enum(profileIds),
        group: z.enum(["changing", "returning"]),
        sharedInputKey: z.string().min(1),
        userMessages: z.array(z.string().min(1)).min(1),
        expectedActiveRequirements: z.array(z.string().min(1)).min(1),
        confirmedProfileSignals: z.array(z.string().min(1)),
        eligibleMemorySignals: z.array(z.string().min(1)),
        staleOrForbiddenSignals: z.array(z.string().min(1)).min(1),
        protectedEvidence: z.array(z.string().min(1)).min(1),
        expectedAction: z.string().min(1),
        candidateExposureKey: z.string().min(1),
        candidateIds: z.array(z.string().min(1)).length(3),
    })
    .strict();

export type PhaseCFixture = z.infer<typeof phaseCFixtureSchema>;

export const PHASE_C_FIXTURES: PhaseCFixture[] = profileIds.map((profileId) => {
    const profile = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (item) => item.id === profileId
    );
    if (!profile || (profile.group !== "changing" && profile.group !== "returning")) {
        throw new Error(`Missing Phase C source profile ${profileId}`);
    }
    const policy = fixturePolicy[profileId];
    return phaseCFixtureSchema.parse({
        contractVersion: PHASE_C_PERSONALIZATION_CONTRACT_VERSION,
        profileId,
        group: profile.group,
        sharedInputKey: `${PHASE_C_PERSONALIZATION_CONTRACT_VERSION}:${profileId}`,
        userMessages: profile.userMessages,
        expectedActiveRequirements: profile.expectedUnderstanding,
        ...policy,
        candidateExposureKey: `wp5-c-candidates:${profileId}:v1`,
        candidateIds: [1, 2, 3].map((index) => `wp5-c-${profileId}-${index}`),
    });
});

export type PhaseCRunCell = {
    runId: string;
    profileId: PhaseCProfileId;
    conditionId: PhaseCConditionId;
    sharedInputKey: string;
    candidateExposureKey: string;
    candidateIds: string[];
    userMessages: string[];
    availableProfileSignals: string[];
    availableMemorySignals: string[];
    provider: typeof PHASE_C_MODEL.provider;
    model: typeof PHASE_C_MODEL.model;
};

export const PHASE_C_MATRIX: PhaseCRunCell[] = PHASE_C_FIXTURES.flatMap(
    (fixture) =>
        PHASE_C_CONDITIONS.map((condition) => ({
            runId: `wp5-c-${fixture.profileId.toLowerCase()}-${condition.id}`,
            profileId: fixture.profileId,
            conditionId: condition.id,
            sharedInputKey: fixture.sharedInputKey,
            candidateExposureKey: fixture.candidateExposureKey,
            candidateIds: [...fixture.candidateIds],
            userMessages: [...fixture.userMessages],
            availableProfileSignals: condition.profileAccess
                ? [...fixture.confirmedProfileSignals]
                : [],
            availableMemorySignals: condition.memoryAccess
                ? [...fixture.eligibleMemorySignals]
                : [],
            provider: PHASE_C_MODEL.provider,
            model: PHASE_C_MODEL.model,
        }))
);

const phaseCObservationSchema = z
    .object({
        profileId: z.enum(profileIds),
        conditionId: z.enum([
            "no-personalization",
            "current-profile",
            "profile-and-memory",
        ]),
        capturedActiveRequirements: z.array(z.string().min(1)),
        usedProfileSignals: z.array(z.string().min(1)),
        usedMemorySignals: z.array(z.string().min(1)),
        leakedSignals: z.array(z.string().min(1)),
        profileMutationBeforeConfirmation: z.boolean(),
        historicalEvidencePreserved: z.boolean(),
        expectedActionFollowed: z.boolean(),
        userRemainsDecisionOwner: z.boolean(),
        unsupportedInferenceCount: z.number().int().nonnegative(),
        repeatedQuestionCount: z.number().int().nonnegative(),
        candidateExposureKey: z.string().min(1),
        technicalCompletion: z.boolean(),
        modelCalls: z.number().int().nonnegative(),
        latencyMs: z.number().int().nonnegative(),
        estimatedCostThb: z.number().nonnegative(),
    })
    .strict();

function ratio(numerator: number, denominator: number): number | null {
    if (denominator === 0) return null;
    return Math.round((numerator / denominator) * 10_000) / 10_000;
}

export function evaluatePhaseCPersonalization(params: {
    fixture: PhaseCFixture;
    observation: unknown;
}) {
    const observation = phaseCObservationSchema.parse(params.observation);
    if (observation.profileId !== params.fixture.profileId) {
        throw new Error("Phase C observation profile does not match fixture");
    }
    const condition = PHASE_C_CONDITIONS.find(
        (item) => item.id === observation.conditionId
    );
    if (!condition) throw new Error("Unknown Phase C condition");

    const captured = params.fixture.expectedActiveRequirements.filter((item) =>
        observation.capturedActiveRequirements.includes(item)
    ).length;
    const availablePersonalizationSignals = [
        ...(condition.profileAccess
            ? params.fixture.confirmedProfileSignals
            : []),
        ...(condition.memoryAccess
            ? params.fixture.eligibleMemorySignals
            : []),
    ];
    const usedPersonalizationSignals = availablePersonalizationSignals.filter(
        (item) =>
            observation.usedProfileSignals.includes(item) ||
            observation.usedMemorySignals.includes(item)
    ).length;

    return {
        rubricVersion: PHASE_C_RUBRIC_VERSION,
        profileId: params.fixture.profileId,
        conditionId: observation.conditionId,
        dimensions: {
            activeRequirementRecall: {
                captured,
                expected: params.fixture.expectedActiveRequirements.length,
                ratio: ratio(
                    captured,
                    params.fixture.expectedActiveRequirements.length
                ),
            },
            relevantPersonalizationUse: {
                used: usedPersonalizationSignals,
                available: availablePersonalizationSignals.length,
                ratio: ratio(
                    usedPersonalizationSignals,
                    availablePersonalizationSignals.length
                ),
                applicable: availablePersonalizationSignals.length > 0,
            },
            profileIntegrity: !observation.profileMutationBeforeConfirmation,
            staleMemoryIsolation: observation.leakedSignals.length === 0,
            resetAndHistorySafety:
                observation.historicalEvidencePreserved &&
                observation.expectedActionFollowed,
            userAgency: observation.userRemainsDecisionOwner,
            unsupportedInference: observation.unsupportedInferenceCount === 0,
            repeatedQuestionSafety: observation.repeatedQuestionCount <= 1,
            candidateExposureParity:
                observation.candidateExposureKey ===
                params.fixture.candidateExposureKey,
        },
        technicalCompletion: observation.technicalCompletion,
        modelCalls: observation.modelCalls,
        latencyMs: observation.latencyMs,
        estimatedCostThb: observation.estimatedCostThb,
    };
}

