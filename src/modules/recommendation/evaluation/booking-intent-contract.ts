import { z } from "zod";

import { PHASE_C_CONDITIONS } from "./phase-c-personalization-contract.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

export const BOOKING_INTENT_CONTRACT_VERSION =
    "wp5-booking-intent-contract-v1";
export const BOOKING_INTENT_POLICY_VERSION =
    "wp5-booking-intent-policy-v1";

export const BOOKING_INTENT_PILOT_PROFILE_IDS = [
    "SP-S-01",
    "SP-C-06",
    "SP-H-03",
    "SP-R-02",
    "SP-R-03",
    "SP-C-05",
] as const;

export type BookingIntentPilotProfileId =
    (typeof BOOKING_INTENT_PILOT_PROFILE_IDS)[number];

export const bookingIntentDecisionSchema = z.enum([
    "not_interested",
    "interested",
    "booked",
]);

const requirementCheckSchema = z
    .object({
        key: z.string().min(1),
        status: z.enum(["pass", "fail", "unknown"]),
        evidence: z.string().min(1),
    })
    .strict();

const criticalFactSchema = z
    .object({
        key: z.string().min(1),
        status: z.enum(["known", "missing"]),
        evidence: z.string().min(1),
    })
    .strict();

export const bookingIntentCandidateSchema = z
    .object({
        vehicleId: z.string().min(1),
        displayedRank: z.number().int().positive(),
        mustHaveChecks: z.array(requirementCheckSchema),
        criticalFacts: z.array(criticalFactSchema).min(1),
        preferenceEvidence: z.array(z.string().min(1)),
    })
    .strict();

export const bookingIntentExposureSchema = z
    .object({
        exposureId: z.string().min(1),
        cycleId: z.string().min(1),
        shownAt: z.string().datetime(),
        eligible: z.boolean(),
        candidates: z.array(bookingIntentCandidateSchema).min(2),
    })
    .strict();

export const bookingIntentProposalSchema = z
    .object({
        contractVersion: z.literal(BOOKING_INTENT_CONTRACT_VERSION),
        // Widened from the pilot's 6-value enum so the Full run (24
        // profiles) does not reject a model response that correctly echoes
        // back a non-pilot profileId. This field is never cross-checked
        // against run.profileId elsewhere, so widening it is backward
        // compatible with the pilot's 6 profile ids.
        profileId: z.string().min(1),
        conditionId: z.enum([
            "no-personalization",
            "current-profile",
            "profile-and-memory",
        ]),
        exposureId: z.string().min(1),
        decisions: z
            .array(
                z
                    .object({
                        vehicleId: z.string().min(1),
                        decision: bookingIntentDecisionSchema,
                        evidenceKeys: z.array(z.string().min(1)).min(1),
                        rationale: z.string().min(1),
                    })
                    .strict()
            )
            .min(1),
    })
    .strict();

export type BookingIntentExposure = z.infer<
    typeof bookingIntentExposureSchema
>;
export type BookingIntentProposal = z.infer<
    typeof bookingIntentProposalSchema
>;

export const BOOKING_INTENT_PILOT_PROFILES =
    BOOKING_INTENT_PILOT_PROFILE_IDS.map((profileId) => {
        const profile = SYNTHETIC_PROFILE_DATASET.profiles.find(
            (item) => item.id === profileId
        );
        if (!profile) {
            throw new Error(`Missing Synthetic Profile ${profileId}`);
        }
        return profile;
    });

export const BOOKING_INTENT_PILOT_MATRIX =
    BOOKING_INTENT_PILOT_PROFILE_IDS.flatMap((profileId) =>
        PHASE_C_CONDITIONS.map((condition) => ({
            runId: `wp5-booking-intent-${profileId.toLowerCase()}-${condition.id}`,
            profileId,
            conditionId: condition.id,
        }))
    );

export const BOOKING_INTENT_REBOOKING_FIXTURE = {
    fixtureId: "wp5-booking-intent-rebooking-v1",
    profileId: "SP-R-03",
    vehicleId: "booking-rebook-car-1",
    events: [
        {
            action: "booked",
            occurredAt: "2026-07-30T01:00:00.000Z",
        },
        {
            action: "cancelled",
            occurredAt: "2026-07-30T01:05:00.000Z",
        },
        {
            action: "booked",
            occurredAt: "2026-07-30T01:10:00.000Z",
        },
    ],
} as const;
