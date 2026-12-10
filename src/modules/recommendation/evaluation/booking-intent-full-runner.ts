import { z } from "zod";

import type { BookingIntentExposure } from "./booking-intent-contract.ts";
import {
    BOOKING_INTENT_FULL_HARD_LIMIT_THB,
    canStartPaidCall,
} from "./booking-intent-cost-estimator.ts";
import {
    BOOKING_INTENT_FULL_EXPERIMENT_ID,
    signalsFor,
} from "./booking-intent-full-dry-run.ts";
import {
    PHASE_C_CONDITIONS,
    type PhaseCConditionId,
} from "./phase-c-personalization-contract.ts";
import type { RealInventoryDataset } from "./real-inventory-exposure.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

export const BOOKING_INTENT_FULL_RUNNER_VERSION =
    "wp5-booking-intent-full-runner-v1";
export const BOOKING_INTENT_FULL_CHECKPOINT_VERSION =
    "wp5-booking-intent-full-checkpoint-v1";
export const BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID =
    `${BOOKING_INTENT_FULL_EXPERIMENT_ID}-live`;
export const BOOKING_INTENT_FULL_TIMEOUT_MS = 120_000;
export const BOOKING_INTENT_FULL_TECHNICAL_RETRY_LIMIT = 1;
export const BOOKING_INTENT_FULL_QUALITY_RETRY_LIMIT = 0;

export type BookingIntentFullScheduledRun = {
    runId: string;
    callId: string;
    checkpointFile: string;
    order: number;
    profileId: string;
    conditionId: PhaseCConditionId;
    userMessages: string[];
    availableProfileSignals: string[];
    availableMemorySignals: string[];
    exposure: BookingIntentExposure;
    latestEligibleExposureId: string;
};

/**
 * Builds all 24 profiles x 3 conditions (72 cells) from a captured real-
 * inventory dataset. Every entry must be status "ready" with a non-null
 * exposure; throws otherwise rather than silently fabricating candidates.
 */
export function buildBookingIntentFullScheduleFromRealInventory(
    dataset: RealInventoryDataset
): BookingIntentFullScheduledRun[] {
    const entries = new Map(
        dataset.entries.map((entry) => [entry.profileId, entry])
    );
    const schedule = SYNTHETIC_PROFILE_DATASET.profiles.flatMap(
        (profile) => {
            const entry = entries.get(profile.id);
            if (!entry || entry.status !== "ready" || !entry.exposure) {
                throw new Error(
                    `Real inventory exposure is not ready for ${profile.id}`
                );
            }
            const signals = signalsFor(profile.id);
            return PHASE_C_CONDITIONS.map((condition) => ({
                runId: `${BOOKING_INTENT_FULL_EXPERIMENT_ID}-${profile.id.toLowerCase()}-${condition.id}`,
                callId: `${BOOKING_INTENT_FULL_EXPERIMENT_ID}-${profile.id.toLowerCase()}-${condition.id}__01`,
                checkpointFile: `${condition.id}__${profile.id}.json`,
                order: 0,
                profileId: profile.id,
                conditionId: condition.id,
                userMessages: [...signals.userMessages],
                availableProfileSignals: condition.profileAccess
                    ? [...signals.profileSignals]
                    : [],
                availableMemorySignals: condition.memoryAccess
                    ? [...signals.memorySignals]
                    : [],
                // Cloned per condition so each scheduled run owns an
                // independent object; the three conditions must never share
                // a reference that lets a mutation in one leak into another.
                exposure: structuredClone(
                    entry.exposure as BookingIntentExposure
                ),
                latestEligibleExposureId: (entry.exposure as BookingIntentExposure)
                    .exposureId,
            }));
        }
    );
    return schedule.map((run, index) => ({ ...run, order: index + 1 }));
}

/**
 * Same rotation strategy as the pilot schedule: each profile starts at a
 * different condition offset so no single condition always runs first.
 */
export function rotateBookingIntentFullSchedule(
    schedule: BookingIntentFullScheduledRun[]
): BookingIntentFullScheduledRun[] {
    const conditionOrders: PhaseCConditionId[][] = [
        ["no-personalization", "current-profile", "profile-and-memory"],
        ["current-profile", "profile-and-memory", "no-personalization"],
        ["profile-and-memory", "no-personalization", "current-profile"],
    ];
    const profileIds = [...new Set(schedule.map((item) => item.profileId))];
    return profileIds.flatMap((profileId, index) => {
        const order = conditionOrders[index % conditionOrders.length];
        return order.map((conditionId) => {
            const run = schedule.find(
                (item) =>
                    item.profileId === profileId &&
                    item.conditionId === conditionId
            );
            if (!run) {
                throw new Error(
                    `Missing ${profileId}/${conditionId} scheduled run`
                );
            }
            return run;
        });
    });
}

export function assertBookingIntentFullIsolation(
    schedule: BookingIntentFullScheduledRun[]
): void {
    if (schedule.length !== 72) {
        throw new Error(
            "Full Booking Intent schedule must contain exactly 72 cells"
        );
    }
    for (const key of ["runId", "callId", "checkpointFile"] as const) {
        if (new Set(schedule.map((item) => item[key])).size !== 72) {
            throw new Error(`Full Booking Intent ${key} must be unique`);
        }
    }
    for (const profile of SYNTHETIC_PROFILE_DATASET.profiles) {
        const runs = schedule.filter((item) => item.profileId === profile.id);
        if (runs.length !== 3) {
            throw new Error(`${profile.id} must have three conditions`);
        }
        const base = runs[0];
        for (const run of runs) {
            if (
                JSON.stringify(run.userMessages) !==
                    JSON.stringify(base.userMessages) ||
                JSON.stringify(run.exposure) !== JSON.stringify(base.exposure)
            ) {
                throw new Error(
                    `Full Booking Intent parity violation in ${run.runId}`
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

export const bookingIntentFullCheckpointSchema = z
    .object({
        schemaVersion: z.literal(BOOKING_INTENT_FULL_CHECKPOINT_VERSION),
        runnerVersion: z.literal(BOOKING_INTENT_FULL_RUNNER_VERSION),
        experimentId: z.literal(BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID),
        runId: z.string().min(1),
        callId: z.string().min(1),
        profileId: z.string().min(1),
        conditionId: z.enum([
            "no-personalization",
            "current-profile",
            "profile-and-memory",
        ]),
        exposureId: z.string().min(1),
        status: z.enum([
            "pending",
            "completed",
            "quality_failure",
            "technical_failure",
            "budget_stopped",
        ]),
        attempts: z.number().int().min(0).max(2),
        rawOutput: z.unknown().nullable(),
        error: z.string().nullable(),
        costThb: z.number().nonnegative(),
        createdAt: z.string().datetime(),
        updatedAt: z.string().datetime(),
    })
    .strict();

export type BookingIntentFullCheckpoint = z.infer<
    typeof bookingIntentFullCheckpointSchema
>;

function createCheckpoint(
    run: BookingIntentFullScheduledRun
): BookingIntentFullCheckpoint {
    const timestamp = new Date().toISOString();
    return bookingIntentFullCheckpointSchema.parse({
        schemaVersion: BOOKING_INTENT_FULL_CHECKPOINT_VERSION,
        runnerVersion: BOOKING_INTENT_FULL_RUNNER_VERSION,
        experimentId: BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID,
        runId: run.runId,
        callId: run.callId,
        profileId: run.profileId,
        conditionId: run.conditionId,
        exposureId: run.exposure.exposureId,
        status: "pending",
        attempts: 0,
        rawOutput: null,
        error: null,
        costThb: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
    });
}

export async function executeBookingIntentFullRun(params: {
    run: BookingIntentFullScheduledRun;
    checkpoint?: BookingIntentFullCheckpoint | null;
    spentThb?: number;
    estimatedNextCallThb?: number;
    hardLimitThb?: number;
    timeoutMs?: number;
    executeCall(
        run: BookingIntentFullScheduledRun,
        attempt: number
    ): Promise<{
        status: "completed" | "quality_failure";
        rawOutput: unknown;
        costThb?: number;
    }>;
    persistCheckpoint(
        checkpoint: BookingIntentFullCheckpoint
    ): Promise<void> | void;
}): Promise<BookingIntentFullCheckpoint> {
    let checkpoint = params.checkpoint
        ? bookingIntentFullCheckpointSchema.parse(params.checkpoint)
        : createCheckpoint(params.run);
    if (
        checkpoint.runId !== params.run.runId ||
        checkpoint.callId !== params.run.callId ||
        checkpoint.exposureId !== params.run.exposure.exposureId
    ) {
        throw new Error(`Checkpoint does not match ${params.run.runId}`);
    }
    if (
        checkpoint.status === "completed" ||
        checkpoint.status === "quality_failure"
    ) {
        return checkpoint;
    }
    const hardLimitThb =
        params.hardLimitThb ?? BOOKING_INTENT_FULL_HARD_LIMIT_THB;
    if (
        !canStartPaidCall({
            spentThb: params.spentThb ?? 0,
            reservedNextCallThb: params.estimatedNextCallThb ?? 0,
            hardLimitThb,
        })
    ) {
        checkpoint = bookingIntentFullCheckpointSchema.parse({
            ...checkpoint,
            status: "budget_stopped",
            error: `Booking Intent hard budget limit of ${hardLimitThb} THB would be exceeded`,
            updatedAt: new Date().toISOString(),
        });
        await params.persistCheckpoint(checkpoint);
        return checkpoint;
    }

    while (
        checkpoint.attempts <= BOOKING_INTENT_FULL_TECHNICAL_RETRY_LIMIT
    ) {
        const attempt = checkpoint.attempts + 1;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const result = await Promise.race([
                params.executeCall(params.run, attempt),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(
                        () =>
                            reject(new Error("Booking Intent call timed out")),
                        params.timeoutMs ?? BOOKING_INTENT_FULL_TIMEOUT_MS
                    );
                }),
            ]);
            if (timer) clearTimeout(timer);
            checkpoint = bookingIntentFullCheckpointSchema.parse({
                ...checkpoint,
                status: result.status,
                attempts: attempt,
                rawOutput: result.rawOutput,
                error: null,
                costThb: checkpoint.costThb + (result.costThb ?? 0),
                updatedAt: new Date().toISOString(),
            });
            await params.persistCheckpoint(checkpoint);
            return checkpoint;
        } catch (error) {
            if (timer) clearTimeout(timer);
            checkpoint = bookingIntentFullCheckpointSchema.parse({
                ...checkpoint,
                status: "technical_failure",
                attempts: attempt,
                error:
                    error instanceof Error
                        ? error.message
                        : "unknown technical failure",
                updatedAt: new Date().toISOString(),
            });
            await params.persistCheckpoint(checkpoint);
            if (attempt > BOOKING_INTENT_FULL_TECHNICAL_RETRY_LIMIT) {
                return checkpoint;
            }
        }
    }
    return checkpoint;
}
