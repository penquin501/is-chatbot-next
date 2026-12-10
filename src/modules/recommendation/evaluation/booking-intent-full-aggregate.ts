import type { PhaseCConditionId } from "./phase-c-personalization-contract.ts";

export const BOOKING_INTENT_FULL_AGGREGATE_VERSION =
    "wp5-booking-intent-full-aggregate-v1";

export type BookingIntentFullAggregateCell = {
    profileId: string;
    conditionId: PhaseCConditionId;
    status: "completed" | "quality_failure" | "technical_failure" | "budget_stopped";
    // displayedRank per vehicleId, from the shared per-profile exposure.
    candidateRanks: Record<string, number>;
    // null when status is not "completed" — there is no valid decision set.
    decisions: Array<{ vehicleId: string; decision: string }> | null;
};

function ratio(numerator: number, denominator: number): number | null {
    if (!denominator) return null;
    return Math.round((numerator / denominator) * 10_000) / 10_000;
}

function mean(values: number[]): number | null {
    if (values.length === 0) return null;
    return (
        Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 10_000) /
        10_000
    );
}

/**
 * Booking is a single structured proposal per conversation (no multi-turn
 * cancellation, Wishlist step, or path length), so only the metrics from
 * BOOKING_CONVERSION_MEASUREMENT.md that apply to a one-shot decision are
 * computed here. Cancellation Rate, Turns/Time to Booking and
 * Wishlist-before-Booking Rate do not apply to this experiment shape and are
 * intentionally omitted rather than reported as zero.
 */
export function aggregateBookingIntentFullResults(
    cells: BookingIntentFullAggregateCell[]
) {
    if (cells.length !== 72) {
        throw new Error("Booking Intent Full aggregate requires exactly 72 cells");
    }
    const keys = cells.map((item) => `${item.profileId}:${item.conditionId}`);
    if (new Set(keys).size !== 72) {
        throw new Error("Booking Intent Full aggregate contains duplicate cells");
    }
    const profileIds = [...new Set(cells.map((item) => item.profileId))];
    if (profileIds.length !== 24) {
        throw new Error("Booking Intent Full aggregate requires exactly 24 profiles");
    }

    const excluded = cells.filter((item) => item.status !== "completed");
    const conditions: PhaseCConditionId[] = [
        "no-personalization",
        "current-profile",
        "profile-and-memory",
    ];

    return {
        schemaVersion: BOOKING_INTENT_FULL_AGGREGATE_VERSION,
        totalCells: cells.length,
        completedCells: cells.length - excluded.length,
        excludedCells: excluded.map((item) => ({
            profileId: item.profileId,
            conditionId: item.conditionId,
            status: item.status,
        })),
        weightedWinner: null,
        conditions: conditions.map((conditionId) => {
            // Eligibility/denominator per BOOKING_CONVERSION_MEASUREMENT.md:
            // only completed cells with a valid decision set are eligible.
            const eligible = cells.filter(
                (item) => item.conditionId === conditionId && item.decisions !== null
            );
            const decisionCounts = { not_interested: 0, interested: 0, booked: 0 };
            const bookedRanks: number[] = [];
            const bookedVehiclesPerCycle: number[] = [];
            let cyclesWithBooking = 0;
            let unattributedBookingCount = 0;

            for (const cell of eligible) {
                const decisions = cell.decisions ?? [];
                let bookedInCycle = 0;
                for (const decision of decisions) {
                    if (decision.decision in decisionCounts) {
                        decisionCounts[
                            decision.decision as keyof typeof decisionCounts
                        ] += 1;
                    }
                    if (decision.decision === "booked") {
                        bookedInCycle += 1;
                        const rank = cell.candidateRanks[decision.vehicleId];
                        if (typeof rank === "number") {
                            bookedRanks.push(rank);
                        } else {
                            unattributedBookingCount += 1;
                        }
                    }
                }
                if (bookedInCycle > 0) {
                    cyclesWithBooking += 1;
                    bookedVehiclesPerCycle.push(bookedInCycle);
                }
            }

            return {
                conditionId,
                eligibleCycles: eligible.length,
                notInterested: decisionCounts.not_interested,
                interested: decisionCounts.interested,
                booked: decisionCounts.booked,
                // No cancellation exists in this one-shot decision format, so
                // Gross and Active Booking Conversion Rate are identical here.
                grossBookingConversionRate: ratio(cyclesWithBooking, eligible.length),
                activeBookingConversionRate: ratio(cyclesWithBooking, eligible.length),
                bookingAtRank1Rate: ratio(
                    bookedRanks.filter((rank) => rank === 1).length,
                    bookedRanks.length
                ),
                meanBookedRank: mean(bookedRanks),
                vehiclesBookedPerConvertedCycle: mean(bookedVehiclesPerCycle),
                unattributedBookingCount,
            };
        }),
        profiles: profileIds.map((profileId) => {
            const perCondition = Object.fromEntries(
                conditions.map((conditionId) => {
                    const cell = cells.find(
                        (item) =>
                            item.profileId === profileId &&
                            item.conditionId === conditionId
                    );
                    return [
                        conditionId,
                        cell?.decisions
                            ? cell.decisions.map((d) => d.decision)
                            : null,
                    ];
                })
            ) as Record<PhaseCConditionId, string[] | null>;
            const complete = conditions.every(
                (conditionId) => perCondition[conditionId] !== null
            );
            const changedByPersonalization =
                complete &&
                new Set(
                    conditions.map((conditionId) =>
                        JSON.stringify(perCondition[conditionId])
                    )
                ).size > 1;
            return {
                profileId,
                decisions: perCondition,
                complete,
                changedByPersonalization,
            };
        }),
    };
}
