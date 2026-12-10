import {
    BOOKING_INTENT_POLICY_VERSION,
    bookingIntentExposureSchema,
    bookingIntentProposalSchema,
} from "./booking-intent-contract.ts";

export type BookingIntentPolicyIssue = {
    code:
        | "candidate_set_mismatch"
        | "duplicate_candidate"
        | "evidence_not_found"
        | "ineligible_exposure"
        | "must_have_not_passed"
        | "critical_fact_missing"
        | "stale_exposure";
    vehicleId: string | null;
    message: string;
};

export function validateBookingIntentProposal(params: {
    proposal: unknown;
    exposure: unknown;
    latestEligibleExposureId: string;
}) {
    const proposal = bookingIntentProposalSchema.parse(params.proposal);
    const exposure = bookingIntentExposureSchema.parse(params.exposure);
    const issues: BookingIntentPolicyIssue[] = [];

    if (!exposure.eligible) {
        issues.push({
            code: "ineligible_exposure",
            vehicleId: null,
            message: "Booking intent requires an eligible recommendation exposure.",
        });
    }
    if (
        proposal.exposureId !== exposure.exposureId ||
        exposure.exposureId !== params.latestEligibleExposureId
    ) {
        issues.push({
            code: "stale_exposure",
            vehicleId: null,
            message: "Proposal must use the latest eligible exposure.",
        });
    }

    const exposedIds = exposure.candidates.map((item) => item.vehicleId);
    const proposedIds = proposal.decisions.map((item) => item.vehicleId);
    if (new Set(proposedIds).size !== proposedIds.length) {
        issues.push({
            code: "duplicate_candidate",
            vehicleId: null,
            message: "Each exposed candidate must be decided exactly once.",
        });
    }
    if (
        proposedIds.length !== exposedIds.length ||
        exposedIds.some((vehicleId) => !proposedIds.includes(vehicleId))
    ) {
        issues.push({
            code: "candidate_set_mismatch",
            vehicleId: null,
            message: "Proposal must compare every candidate in the same exposure.",
        });
    }

    for (const decision of proposal.decisions) {
        const candidate = exposure.candidates.find(
            (item) => item.vehicleId === decision.vehicleId
        );
        if (!candidate) continue;
        const availableEvidence = new Set([
            ...candidate.mustHaveChecks.map((item) => item.key),
            ...candidate.criticalFacts.map((item) => item.key),
            ...candidate.preferenceEvidence,
        ]);
        if (
            decision.evidenceKeys.some((key) => !availableEvidence.has(key))
        ) {
            issues.push({
                code: "evidence_not_found",
                vehicleId: decision.vehicleId,
                message: "Decision cites evidence that is absent from the candidate.",
            });
        }
        if (decision.decision !== "booked") continue;
        if (
            candidate.mustHaveChecks.some((item) => item.status !== "pass")
        ) {
            issues.push({
                code: "must_have_not_passed",
                vehicleId: decision.vehicleId,
                message: "Booked candidates must pass every must-have.",
            });
        }
        if (
            candidate.criticalFacts.some((item) => item.status !== "known")
        ) {
            issues.push({
                code: "critical_fact_missing",
                vehicleId: decision.vehicleId,
                message: "Booked candidates require every critical fact to be known.",
            });
        }
    }

    return {
        policyVersion: BOOKING_INTENT_POLICY_VERSION,
        accepted: issues.length === 0,
        issues,
        proposal,
    };
}

export function validateBookingEventSequence(
    events: Array<{
        action: "booked" | "cancelled";
        occurredAt: string;
    }>
) {
    const issues: string[] = [];
    let active = false;
    let previousTimestamp = "";

    events.forEach((event, index) => {
        if (previousTimestamp && event.occurredAt <= previousTimestamp) {
            issues.push(`event ${index} is not chronological`);
        }
        if (event.action === "booked" && active) {
            issues.push(`event ${index} duplicates an active booking`);
        }
        if (event.action === "cancelled" && !active) {
            issues.push(`event ${index} cancels a non-active booking`);
        }
        active = event.action === "booked";
        previousTimestamp = event.occurredAt;
    });

    return {
        valid: issues.length === 0,
        active,
        issues,
    };
}

