import {
    PHASE_C_CONDITIONS,
    PHASE_C_FIXTURES,
    type PhaseCConditionId,
} from "./phase-c-personalization-contract.ts";
import {
    realInventoryDatasetSchema,
    type RealInventoryDataset,
} from "./real-inventory-exposure.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

export const BOOKING_INTENT_FULL_DRY_RUN_VERSION =
    "wp5-booking-intent-full-dry-run-v1";
export const BOOKING_INTENT_FULL_EXPERIMENT_ID =
    "wp5-booking-intent-full-v1";

export type BookingIntentFullDryRunCell = {
    order: number;
    runId: string;
    callId: string;
    checkpointFile: string;
    profileId: string;
    conditionId: PhaseCConditionId;
    executionStatus: "ready" | "blocked_insufficient_candidates";
    blockReason: string | null;
    exposureId: string | null;
    candidateIds: string[];
    userMessages: string[];
    availableProfileSignals: string[];
    availableMemorySignals: string[];
};

export function signalsFor(profileId: string) {
    const profile = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (item) => item.id === profileId
    );
    if (!profile) throw new Error(`Missing Synthetic Profile ${profileId}`);
    const fixture = PHASE_C_FIXTURES.find(
        (item) => item.profileId === profileId
    );
    return {
        userMessages: [...profile.userMessages],
        profileSignals: fixture
            ? [...fixture.confirmedProfileSignals]
            : [...profile.expectedUnderstanding],
        memorySignals: fixture
            ? [...fixture.eligibleMemorySignals]
            : [],
    };
}

export function buildBookingIntentFullDryRun(
    input: RealInventoryDataset,
    generatedAt: string
) {
    const dataset = realInventoryDatasetSchema.parse(input);
    const entries = new Map(
        dataset.entries.map((entry) => [entry.profileId, entry])
    );
    const cells: BookingIntentFullDryRunCell[] =
        SYNTHETIC_PROFILE_DATASET.profiles.flatMap((profile, profileIndex) => {
            const entry = entries.get(profile.id);
            if (!entry) {
                throw new Error(
                    `Real inventory dataset is missing ${profile.id}`
                );
            }
            const signals = signalsFor(profile.id);
            return PHASE_C_CONDITIONS.map((condition, conditionIndex) => {
                const ready =
                    entry.status === "ready" && entry.exposure !== null;
                return {
                    order:
                        profileIndex * PHASE_C_CONDITIONS.length +
                        conditionIndex +
                        1,
                    runId: `${BOOKING_INTENT_FULL_EXPERIMENT_ID}-${profile.id.toLowerCase()}-${condition.id}`,
                    callId: `${BOOKING_INTENT_FULL_EXPERIMENT_ID}-${profile.id.toLowerCase()}-${condition.id}__01`,
                    checkpointFile: `${condition.id}__${profile.id}.json`,
                    profileId: profile.id,
                    conditionId: condition.id,
                    executionStatus: ready
                        ? "ready"
                        : "blocked_insufficient_candidates",
                    blockReason: ready
                        ? null
                        : entry.error ??
                          "real inventory exposure is not ready",
                    exposureId: entry.exposure?.exposureId ?? null,
                    candidateIds:
                        entry.exposure?.candidates.map(
                            (candidate) => candidate.vehicleId
                        ) ?? [],
                    userMessages: [...signals.userMessages],
                    availableProfileSignals: condition.profileAccess
                        ? [...signals.profileSignals]
                        : [],
                    availableMemorySignals: condition.memoryAccess
                        ? [...signals.memorySignals]
                        : [],
                } satisfies BookingIntentFullDryRunCell;
            });
        });

    assertBookingIntentFullDryRun(cells);
    const readyCells = cells.filter(
        (cell) => cell.executionStatus === "ready"
    ).length;
    return {
        schemaVersion: BOOKING_INTENT_FULL_DRY_RUN_VERSION,
        experimentId: BOOKING_INTENT_FULL_EXPERIMENT_ID,
        generatedAt,
        executionMode: "dry-run",
        providerCalls: 0,
        costThb: 0,
        sourceDatasetId: dataset.datasetId,
        plannedProfiles: SYNTHETIC_PROFILE_DATASET.profiles.length,
        plannedConditions: PHASE_C_CONDITIONS.length,
        plannedCells: cells.length,
        readyCells,
        blockedCells: cells.length - readyCells,
        cells,
    } as const;
}

export function assertBookingIntentFullDryRun(
    cells: BookingIntentFullDryRunCell[]
) {
    if (cells.length !== 72) {
        throw new Error("Full Booking Intent dry-run must contain 72 cells");
    }
    for (const key of ["runId", "callId", "checkpointFile"] as const) {
        if (new Set(cells.map((cell) => cell[key])).size !== cells.length) {
            throw new Error(`Full Booking Intent ${key} must be unique`);
        }
    }
    for (const profile of SYNTHETIC_PROFILE_DATASET.profiles) {
        const runs = cells.filter((cell) => cell.profileId === profile.id);
        if (runs.length !== 3) {
            throw new Error(`${profile.id} must have three conditions`);
        }
        const baseline = runs[0];
        for (const run of runs) {
            if (
                JSON.stringify(run.userMessages) !==
                    JSON.stringify(baseline.userMessages) ||
                run.exposureId !== baseline.exposureId ||
                JSON.stringify(run.candidateIds) !==
                    JSON.stringify(baseline.candidateIds) ||
                run.executionStatus !== baseline.executionStatus
            ) {
                throw new Error(
                    `Full Booking Intent candidate parity violation in ${profile.id}`
                );
            }
            const condition = PHASE_C_CONDITIONS.find(
                (item) => item.id === run.conditionId
            );
            if (!condition) throw new Error("Unknown condition");
            if (
                (!condition.profileAccess &&
                    run.availableProfileSignals.length > 0) ||
                (!condition.memoryAccess &&
                    run.availableMemorySignals.length > 0)
            ) {
                throw new Error(
                    `Full Booking Intent access violation in ${run.runId}`
                );
            }
        }
    }
}
