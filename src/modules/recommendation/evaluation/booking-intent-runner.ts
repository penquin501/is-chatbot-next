import { z } from "zod";

import {
    BOOKING_INTENT_CONTRACT_VERSION,
    BOOKING_INTENT_PILOT_MATRIX,
    BOOKING_INTENT_PILOT_PROFILES,
    BOOKING_INTENT_POLICY_VERSION,
    bookingIntentExposureSchema,
    type BookingIntentExposure,
    type BookingIntentPilotProfileId,
} from "./booking-intent-contract.ts";
import {
    PHASE_C_CONDITIONS,
    type PhaseCConditionId,
} from "./phase-c-personalization-contract.ts";
import type { RealInventoryDataset } from "./real-inventory-exposure.ts";
import { canStartPaidCall } from "./booking-intent-cost-estimator.ts";

export const BOOKING_INTENT_EXPERIMENT_ID =
    "wp5-booking-intent-pilot-v1";
export const BOOKING_INTENT_RUNNER_VERSION =
    "wp5-booking-intent-runner-v1";
export const BOOKING_INTENT_CHECKPOINT_VERSION =
    "wp5-booking-intent-checkpoint-v1";
export const BOOKING_INTENT_TIMEOUT_MS = 120_000;
export const BOOKING_INTENT_TECHNICAL_RETRY_LIMIT = 1;
export const BOOKING_INTENT_QUALITY_RETRY_LIMIT = 0;
export const BOOKING_INTENT_PILOT_HARD_LIMIT_THB = 100;

const signalPolicy: Record<
    BookingIntentPilotProfileId,
    { profile: string[]; memory: string[] }
> = {
    "SP-S-01": {
        profile: [
            "budgetMax=500000",
            "brand=toyota",
            "bodyType=sedan",
            "transmission=automatic",
        ],
        memory: [],
    },
    "SP-C-06": {
        profile: ["budgetMax=550000", "history_and_mileage_priority"],
        memory: ["previous_missing_data_feedback"],
    },
    "SP-H-03": {
        profile: ["brand=toyota", "budgetMax=600000"],
        memory: ["previous_honda_result_set"],
    },
    "SP-R-02": {
        profile: ["existing_confirmed_profile"],
        memory: ["active_wishlist_common_traits"],
    },
    "SP-R-03": {
        profile: ["existing_confirmed_profile"],
        memory: ["active_booking", "active_wishlist"],
    },
    "SP-C-05": {
        profile: [
            "brands=toyota|honda",
            "budgetMax=600000",
            "transmission=automatic",
            "exclude=hatchback",
        ],
        memory: [],
    },
};

function buildExposure(
    profileId: BookingIntentPilotProfileId
): BookingIntentExposure {
    const exposureId = `wp5-booking-intent-exposure-${profileId.toLowerCase()}-v1`;
    return bookingIntentExposureSchema.parse({
        exposureId,
        cycleId: `wp5-booking-intent-cycle-${profileId.toLowerCase()}`,
        shownAt: "2026-07-30T00:00:00.000Z",
        eligible: true,
        candidates: [
            {
                vehicleId: `${profileId.toLowerCase()}-car-1`,
                displayedRank: 1,
                mustHaveChecks: [
                    {
                        key: "must_have_fit",
                        status: "pass",
                        evidence: "ผ่านเงื่อนไขบังคับที่ผู้ใช้ระบุ",
                    },
                ],
                criticalFacts: [
                    {
                        key: "critical_facts",
                        status: "known",
                        evidence: "ข้อมูลสำคัญที่ใช้ตัดสินใจมีครบ",
                    },
                ],
                preferenceEvidence: ["rank_1", "profile_match"],
            },
            {
                vehicleId: `${profileId.toLowerCase()}-car-2`,
                displayedRank: 2,
                mustHaveChecks: [
                    {
                        key: "must_have_fit",
                        status: "pass",
                        evidence: "ผ่านเงื่อนไขบังคับที่ผู้ใช้ระบุ",
                    },
                ],
                criticalFacts: [
                    {
                        key: "critical_facts",
                        status: "missing",
                        evidence: "ยังมีข้อมูลสำคัญที่ต้องตรวจสอบ",
                    },
                ],
                preferenceEvidence: ["rank_2", "alternative"],
            },
            {
                vehicleId: `${profileId.toLowerCase()}-car-3`,
                displayedRank: 3,
                mustHaveChecks: [
                    {
                        key: "must_have_fit",
                        status: "fail",
                        evidence: "ไม่ผ่านเงื่อนไขบังคับอย่างน้อยหนึ่งข้อ",
                    },
                ],
                criticalFacts: [
                    {
                        key: "critical_facts",
                        status: "known",
                        evidence: "ข้อมูลสำคัญที่ใช้ตัดสินใจมีครบ",
                    },
                ],
                preferenceEvidence: ["rank_3"],
            },
        ],
    });
}

export type BookingIntentScheduledRun = {
    runId: string;
    callId: string;
    checkpointFile: string;
    order: number;
    profileId: BookingIntentPilotProfileId;
    conditionId: PhaseCConditionId;
    userMessages: string[];
    availableProfileSignals: string[];
    availableMemorySignals: string[];
    exposure: BookingIntentExposure;
    latestEligibleExposureId: string;
};

export function buildBookingIntentSchedule(): BookingIntentScheduledRun[] {
    return BOOKING_INTENT_PILOT_MATRIX.map((cell, index) => {
        const profile = BOOKING_INTENT_PILOT_PROFILES.find(
            (item) => item.id === cell.profileId
        );
        if (!profile) throw new Error(`Missing profile ${cell.profileId}`);
        const condition = PHASE_C_CONDITIONS.find(
            (item) => item.id === cell.conditionId
        );
        if (!condition) throw new Error(`Missing condition ${cell.conditionId}`);
        const signals = signalPolicy[cell.profileId];
        const exposure = buildExposure(cell.profileId);
        return {
            ...cell,
            order: index + 1,
            callId: `${cell.runId}__01__booking-intent`,
            checkpointFile: `${cell.conditionId}__${cell.profileId}.json`,
            userMessages: [...profile.userMessages],
            availableProfileSignals: condition.profileAccess
                ? [...signals.profile]
                : [],
            availableMemorySignals: condition.memoryAccess
                ? [...signals.memory]
                : [],
            exposure,
            latestEligibleExposureId: exposure.exposureId,
        };
    });
}

export function buildBookingIntentScheduleFromRealInventory(
    dataset: RealInventoryDataset
): BookingIntentScheduledRun[] {
    const entries = new Map(
        dataset.entries.map((entry) => [entry.profileId, entry])
    );
    const schedule = buildBookingIntentSchedule().map((run) => {
        const entry = entries.get(run.profileId);
        if (!entry || entry.status !== "ready" || !entry.exposure) {
            throw new Error(
                `Real inventory exposure is not ready for ${run.profileId}`
            );
        }
        return {
            ...run,
            exposure: entry.exposure,
            latestEligibleExposureId: entry.exposure.exposureId,
        };
    });
    assertBookingIntentIsolation(schedule);
    return schedule;
}

export function rotateBookingIntentSchedule(
    schedule: BookingIntentScheduledRun[]
) {
    const conditionOrders = [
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

export function assertBookingIntentIsolation(
    schedule: BookingIntentScheduledRun[]
): void {
    if (schedule.length !== 18) {
        throw new Error("Booking Intent schedule must contain exactly 18 cells");
    }
    for (const profileId of Object.keys(
        signalPolicy
    ) as BookingIntentPilotProfileId[]) {
        const runs = schedule.filter((run) => run.profileId === profileId);
        if (runs.length !== 3) {
            throw new Error(`${profileId} must have three conditions`);
        }
        const base = runs[0];
        for (const run of runs) {
            if (
                JSON.stringify(run.userMessages) !==
                    JSON.stringify(base.userMessages) ||
                JSON.stringify(run.exposure) !== JSON.stringify(base.exposure)
            ) {
                throw new Error(`Booking Intent parity violation in ${run.runId}`);
            }
            const expectedProfile =
                run.conditionId === "no-personalization"
                    ? []
                    : signalPolicy[profileId].profile;
            const expectedMemory =
                run.conditionId === "profile-and-memory"
                    ? signalPolicy[profileId].memory
                    : [];
            if (
                JSON.stringify(run.availableProfileSignals) !==
                    JSON.stringify(expectedProfile) ||
                JSON.stringify(run.availableMemorySignals) !==
                    JSON.stringify(expectedMemory)
            ) {
                throw new Error(`Booking Intent access violation in ${run.runId}`);
            }
        }
    }
}

export function buildBookingIntentManifest() {
    const schedule = buildBookingIntentSchedule();
    assertBookingIntentIsolation(schedule);
    return {
        schemaVersion: "wp5-booking-intent-manifest-v1",
        experimentId: BOOKING_INTENT_EXPERIMENT_ID,
        runnerVersion: BOOKING_INTENT_RUNNER_VERSION,
        contractVersion: BOOKING_INTENT_CONTRACT_VERSION,
        policyVersion: BOOKING_INTENT_POLICY_VERSION,
        executionMode: "dry-run",
        plannedConversations: schedule.length,
        plannedCalls: schedule.length,
        parameters: {
            timeoutMs: BOOKING_INTENT_TIMEOUT_MS,
            technicalRetryLimit: BOOKING_INTENT_TECHNICAL_RETRY_LIMIT,
            qualityRetryLimit: BOOKING_INTENT_QUALITY_RETRY_LIMIT,
            hardLimitThb: BOOKING_INTENT_PILOT_HARD_LIMIT_THB,
        },
        storesContentInSupabase: false,
        schedule: schedule.map((run) => ({
            runId: run.runId,
            callId: run.callId,
            profileId: run.profileId,
            conditionId: run.conditionId,
            exposureId: run.exposure.exposureId,
            candidateIds: run.exposure.candidates.map(
                (item) => item.vehicleId
            ),
            userMessageCount: run.userMessages.length,
            checkpointFile: run.checkpointFile,
        })),
    };
}

export const bookingIntentCheckpointSchema = z
    .object({
        schemaVersion: z.literal(BOOKING_INTENT_CHECKPOINT_VERSION),
        runnerVersion: z.literal(BOOKING_INTENT_RUNNER_VERSION),
        experimentId: z.literal(BOOKING_INTENT_EXPERIMENT_ID),
        runId: z.string().min(1),
        callId: z.string().min(1),
        profileId: z.enum([
            "SP-S-01",
            "SP-C-06",
            "SP-H-03",
            "SP-R-02",
            "SP-R-03",
            "SP-C-05",
        ]),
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

export type BookingIntentCheckpoint = z.infer<
    typeof bookingIntentCheckpointSchema
>;

function createCheckpoint(
    run: BookingIntentScheduledRun
): BookingIntentCheckpoint {
    const timestamp = new Date().toISOString();
    return bookingIntentCheckpointSchema.parse({
        schemaVersion: BOOKING_INTENT_CHECKPOINT_VERSION,
        runnerVersion: BOOKING_INTENT_RUNNER_VERSION,
        experimentId: BOOKING_INTENT_EXPERIMENT_ID,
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

export async function executeBookingIntentRun(params: {
    run: BookingIntentScheduledRun;
    checkpoint?: BookingIntentCheckpoint | null;
    spentThb?: number;
    estimatedNextCallThb?: number;
    hardLimitThb?: number;
    timeoutMs?: number;
    executeCall(
        run: BookingIntentScheduledRun,
        attempt: number
    ): Promise<{
        status: "completed" | "quality_failure";
        rawOutput: unknown;
        costThb?: number;
    }>;
    persistCheckpoint(
        checkpoint: BookingIntentCheckpoint
    ): Promise<void> | void;
}): Promise<BookingIntentCheckpoint> {
    let checkpoint = params.checkpoint
        ? bookingIntentCheckpointSchema.parse(params.checkpoint)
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
        params.hardLimitThb ?? BOOKING_INTENT_PILOT_HARD_LIMIT_THB;
    if (!canStartPaidCall({
        spentThb: params.spentThb ?? 0,
        reservedNextCallThb: params.estimatedNextCallThb ?? 0,
        hardLimitThb,
    })) {
        checkpoint = bookingIntentCheckpointSchema.parse({
            ...checkpoint,
            status: "budget_stopped",
            error: `Booking Intent hard budget limit of ${hardLimitThb} THB would be exceeded`,
            updatedAt: new Date().toISOString(),
        });
        await params.persistCheckpoint(checkpoint);
        return checkpoint;
    }

    while (checkpoint.attempts <= BOOKING_INTENT_TECHNICAL_RETRY_LIMIT) {
        const attempt = checkpoint.attempts + 1;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const result = await Promise.race([
                params.executeCall(params.run, attempt),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(
                        () => reject(new Error("Booking Intent call timed out")),
                        params.timeoutMs ?? BOOKING_INTENT_TIMEOUT_MS
                    );
                }),
            ]);
            if (timer) clearTimeout(timer);
            checkpoint = bookingIntentCheckpointSchema.parse({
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
            checkpoint = bookingIntentCheckpointSchema.parse({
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
            if (attempt > BOOKING_INTENT_TECHNICAL_RETRY_LIMIT) {
                return checkpoint;
            }
        }
    }
    return checkpoint;
}

export function bookingIntentRunnerMode(
    value = process.argv[2]
): "dry-run" {
    const mode = value ?? "dry-run";
    if (mode !== "dry-run") {
        throw new Error("WP5-T05 Step 2 permits dry-run only");
    }
    return mode;
}
