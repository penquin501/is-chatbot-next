import { z } from "zod";

import {
    PHASE_B_ARCHITECTURE_CONTRACT_VERSION,
    PHASE_B_CONDITIONS,
    PHASE_B_FIXTURES,
    PHASE_B_MODEL,
    PHASE_B_RUBRIC_VERSION,
    type PhaseBConditionId,
    type PhaseBFixture,
} from "./phase-b-architecture-contract.ts";

export const PHASE_B_EXPERIMENT_ID =
    "wp5-b-architecture-comparison-v1";
export const PHASE_B_RUNNER_VERSION = "wp5-phase-b-runner-v2";
export const PHASE_B_MANIFEST_VERSION = "wp5-phase-b-manifest-v2";
export const PHASE_B_CHECKPOINT_VERSION = "wp5-phase-b-checkpoint-v2";
export const PHASE_B_TIMEOUT_MS = 120_000;
export const PHASE_B_TECHNICAL_RETRY_LIMIT = 1;
export const PHASE_B_QUALITY_RETRY_LIMIT = 0;
export const PHASE_B_HARD_LIMIT_THB = 900;

export const phaseBSpecialistSchema = z.enum([
    "mechanic",
    "valuation",
    "document_risk",
    "usage",
]);
export type PhaseBSpecialist = z.infer<typeof phaseBSpecialistSchema>;

const callRoleSchema = z.enum([
    "generalist",
    "advisor_selection",
    "specialist",
    "synthesis",
]);

export type PhaseBCallRole = z.infer<typeof callRoleSchema>;

export type PhaseBPlannedCall = {
    callId: string;
    runId: string;
    role: PhaseBCallRole;
    specialist: PhaseBSpecialist | null;
    order: number;
};

export type PhaseBScheduledRun = {
    order: number;
    profileId: string;
    conditionId: PhaseBConditionId;
    runId: string;
    checkpointFile: string;
    sharedInputKey: string;
    fixture: PhaseBFixture;
    calls: PhaseBPlannedCall[];
};

const checkpointCallSchema = z
    .object({
        callId: z.string().min(1),
        role: callRoleSchema,
        specialist: phaseBSpecialistSchema.nullable(),
        status: z.enum([
            "pending",
            "completed",
            "quality_failure",
            "technical_failure",
        ]),
        attempts: z.number().int().min(0).max(2),
        rawOutput: z.unknown().nullable(),
        error: z.string().nullable(),
        startedAt: z.string().datetime().nullable(),
        completedAt: z.string().datetime().nullable(),
    })
    .strict();

export const phaseBCheckpointSchema = z
    .object({
        schemaVersion: z.literal(PHASE_B_CHECKPOINT_VERSION),
        runnerVersion: z.literal(PHASE_B_RUNNER_VERSION),
        experimentId: z.literal(PHASE_B_EXPERIMENT_ID),
        profileId: z.string().min(1),
        conditionId: z.enum(["single", "full-multi", "conditional-multi"]),
        runId: z.string().min(1),
        sharedInputKey: z.string().min(1),
        status: z.enum([
            "pending",
            "completed",
            "quality_failure",
            "technical_failure",
            "budget_stopped",
        ]),
        calls: z.array(checkpointCallSchema).min(1),
        createdAt: z.string().datetime(),
        updatedAt: z.string().datetime(),
    })
    .strict();

export type PhaseBCheckpoint = z.infer<
    typeof phaseBCheckpointSchema
>;

export type PhaseBCallExecutionResult = {
    status: "completed" | "quality_failure";
    rawOutput: unknown;
    selectedSpecialists?: PhaseBSpecialist[];
};

export type PhaseBRunnerDependencies = {
    executeCall(params: {
        run: PhaseBScheduledRun;
        call: PhaseBPlannedCall;
        attempt: number;
        completedCalls: PhaseBCheckpoint["calls"];
    }): Promise<PhaseBCallExecutionResult>;
    beforeCall(params: {
        run: PhaseBScheduledRun;
        call: PhaseBPlannedCall;
        attempt: number;
    }): Promise<void> | void;
    persistCheckpoint(checkpoint: PhaseBCheckpoint): Promise<void> | void;
    now?: () => Date;
    timeoutMs?: number;
};

export class PhaseBBudgetLimitError extends Error {
    readonly code = "phase_b_budget_limit";

    constructor(message = "Phase B hard budget limit would be exceeded") {
        super(message);
        this.name = "PhaseBBudgetLimitError";
    }
}

export class PhaseBTimeoutError extends Error {
    readonly code = "phase_b_call_timeout";

    constructor() {
        super("Phase B model call timed out");
        this.name = "PhaseBTimeoutError";
    }
}

function call(
    runId: string,
    order: number,
    role: PhaseBCallRole,
    specialist: PhaseBPlannedCall["specialist"] = null
): PhaseBPlannedCall {
    return {
        callId: `${runId}__${String(order).padStart(2, "0")}__${specialist ?? role}`,
        runId,
        role,
        specialist,
        order,
    };
}

export function buildPhaseBCallPlan(params: {
    fixture: PhaseBFixture;
    conditionId: PhaseBConditionId;
    runId: string;
}): PhaseBPlannedCall[] {
    if (params.conditionId === "single") {
        return [call(params.runId, 1, "generalist")];
    }
    if (params.conditionId === "full-multi") {
        const specialists = [
            "usage",
            "mechanic",
            "valuation",
            "document_risk",
        ] as const;
        return [
            ...specialists.map((specialist, index) =>
                call(params.runId, index + 1, "specialist", specialist)
            ),
            call(params.runId, 5, "synthesis"),
        ];
    }

    return [call(params.runId, 1, "advisor_selection")];
}

function buildConditionalFollowUpCalls(
    runId: string,
    specialists: PhaseBSpecialist[]
): PhaseBPlannedCall[] {
    const canonicalOrder: PhaseBSpecialist[] = [
        "usage",
        "mechanic",
        "valuation",
        "document_risk",
    ];
    const selected = canonicalOrder.filter((item) =>
        specialists.includes(item)
    );
    return [
        ...selected.map((specialist, index) =>
            call(runId, index + 2, "specialist", specialist)
        ),
        ...(selected.length > 0
            ? [call(runId, selected.length + 2, "synthesis")]
            : []),
    ];
}

export function buildPhaseBSchedule(): PhaseBScheduledRun[] {
    return PHASE_B_FIXTURES.flatMap((fixture, profileIndex) =>
        PHASE_B_CONDITIONS.map((_, offset) => {
            const condition =
                PHASE_B_CONDITIONS[
                    (profileIndex + offset) %
                        PHASE_B_CONDITIONS.length
                ];
            const runId = `wp5-b-${fixture.profileId.toLowerCase()}-${condition.id}`;
            return {
                order:
                    profileIndex * PHASE_B_CONDITIONS.length +
                    offset +
                    1,
                profileId: fixture.profileId,
                conditionId: condition.id,
                runId,
                checkpointFile: `${condition.id}__${fixture.profileId}.json`,
                sharedInputKey: fixture.sharedInputKey,
                fixture,
                calls: buildPhaseBCallPlan({
                    fixture,
                    conditionId: condition.id,
                    runId,
                }),
            };
        })
    );
}

export function buildPhaseBManifest() {
    const schedule = buildPhaseBSchedule();
    return {
        schemaVersion: PHASE_B_MANIFEST_VERSION,
        runnerVersion: PHASE_B_RUNNER_VERSION,
        experimentId: PHASE_B_EXPERIMENT_ID,
        architectureContractVersion:
            PHASE_B_ARCHITECTURE_CONTRACT_VERSION,
        rubricVersion: PHASE_B_RUBRIC_VERSION,
        provider: PHASE_B_MODEL.provider,
        model: PHASE_B_MODEL.model,
        plannedConversations: schedule.length,
        initialPlannedCalls: schedule.reduce(
            (sum, run) => sum + run.calls.length,
            0
        ),
        expectedDryRunCalls: PHASE_B_FIXTURES.reduce(
            (sum, fixture) =>
                sum +
                1 +
                5 +
                1 +
                fixture.expectedConditionalSpecialists.length +
                (fixture.expectedConditionalSpecialists.length > 0 ? 1 : 0),
            0
        ),
        callRange: {
            minimum: schedule.reduce(
                (sum, run) => sum + run.calls.length,
                0
            ),
            maximum:
                schedule.reduce((sum, run) => sum + run.calls.length, 0) +
                PHASE_B_FIXTURES.length * 5,
        },
        parameters: {
            samplingMode: "provider_default",
            temperature: null,
            maxOutputTokens: 4000,
            timeoutMs: PHASE_B_TIMEOUT_MS,
            technicalRetryLimit: PHASE_B_TECHNICAL_RETRY_LIMIT,
            qualityRetryLimit: PHASE_B_QUALITY_RETRY_LIMIT,
            hardLimitThb: PHASE_B_HARD_LIMIT_THB,
        },
        storesContentInSupabase: false,
        rawResultLocation: `artifacts/experiments/${PHASE_B_EXPERIMENT_ID}/raw`,
        schedule: schedule.map((run) => ({
            order: run.order,
            profileId: run.profileId,
            conditionId: run.conditionId,
            runId: run.runId,
            checkpointFile: run.checkpointFile,
            sharedInputKey: run.sharedInputKey,
            calls: run.calls,
        })),
    };
}

export function createPhaseBCheckpoint(
    run: PhaseBScheduledRun,
    now = new Date()
): PhaseBCheckpoint {
    const timestamp = now.toISOString();
    return phaseBCheckpointSchema.parse({
        schemaVersion: PHASE_B_CHECKPOINT_VERSION,
        runnerVersion: PHASE_B_RUNNER_VERSION,
        experimentId: PHASE_B_EXPERIMENT_ID,
        profileId: run.profileId,
        conditionId: run.conditionId,
        runId: run.runId,
        sharedInputKey: run.sharedInputKey,
        status: "pending",
        calls: run.calls.map((plannedCall) => ({
            callId: plannedCall.callId,
            role: plannedCall.role,
            specialist: plannedCall.specialist,
            status: "pending",
            attempts: 0,
            rawOutput: null,
            error: null,
            startedAt: null,
            completedAt: null,
        })),
        createdAt: timestamp,
        updatedAt: timestamp,
    });
}

function validateCheckpointForRun(
    run: PhaseBScheduledRun,
    checkpoint: PhaseBCheckpoint
): void {
    if (
        checkpoint.runId !== run.runId ||
        checkpoint.sharedInputKey !== run.sharedInputKey ||
        checkpoint.profileId !== run.profileId ||
        checkpoint.conditionId !== run.conditionId
    ) {
        throw new Error(`Phase B checkpoint does not match run ${run.runId}`);
    }
    const plannedCallIds = run.calls.map((item) => item.callId);
    const checkpointCallIds = checkpoint.calls.map((item) => item.callId);
    if (
        checkpointCallIds.length < plannedCallIds.length ||
        plannedCallIds.some(
            (callId, index) => callId !== checkpointCallIds[index]
        )
    ) {
        throw new Error(
            `Phase B checkpoint call plan does not match run ${run.runId}`
        );
    }
    if (
        checkpoint.calls.some(
            (item, index) =>
                item.callId !==
                `${run.runId}__${String(index + 1).padStart(2, "0")}__${
                    item.specialist ?? item.role
                }`
        )
    ) {
        throw new Error(
            `Phase B checkpoint dynamic call order is invalid for ${run.runId}`
        );
    }
}

async function withTimeout<T>(
    operation: Promise<T>,
    timeoutMs: number
): Promise<T> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            operation,
            new Promise<T>((_, reject) => {
                timeout = setTimeout(
                    () => reject(new PhaseBTimeoutError()),
                    timeoutMs
                );
            }),
        ]);
    } finally {
        if (timeout) clearTimeout(timeout);
    }
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "unknown technical failure";
}

function finalCheckpointStatus(
    checkpoint: PhaseBCheckpoint
): PhaseBCheckpoint["status"] {
    if (
        checkpoint.calls.some((item) => item.status === "technical_failure")
    ) {
        return "technical_failure";
    }
    if (
        checkpoint.calls.some((item) => item.status === "quality_failure")
    ) {
        return "quality_failure";
    }
    if (checkpoint.calls.every((item) => item.status === "completed")) {
        return "completed";
    }
    return "pending";
}

export async function executePhaseBScheduledRun(params: {
    run: PhaseBScheduledRun;
    checkpoint?: PhaseBCheckpoint | null;
    dependencies: PhaseBRunnerDependencies;
}): Promise<PhaseBCheckpoint> {
    const now = params.dependencies.now ?? (() => new Date());
    const timeoutMs =
        params.dependencies.timeoutMs ?? PHASE_B_TIMEOUT_MS;
    const checkpoint = params.checkpoint
        ? phaseBCheckpointSchema.parse(params.checkpoint)
        : createPhaseBCheckpoint(params.run, now());
    validateCheckpointForRun(params.run, checkpoint);

    for (let index = 0; index < checkpoint.calls.length; index += 1) {
        const callState = checkpoint.calls[index];
        const plannedCall: PhaseBPlannedCall = {
            callId: callState.callId,
            runId: params.run.runId,
            role: callState.role,
            specialist: callState.specialist,
            order: index + 1,
        };
        if (
            callState.status === "completed" ||
            callState.status === "quality_failure"
        ) {
            continue;
        }
        if (
            callState.status === "technical_failure" &&
            callState.attempts > PHASE_B_TECHNICAL_RETRY_LIMIT
        ) {
            break;
        }

        while (
            callState.attempts <= PHASE_B_TECHNICAL_RETRY_LIMIT &&
            callState.status !== "completed"
        ) {
            const attempt = callState.attempts + 1;
            try {
                await params.dependencies.beforeCall({
                    run: params.run,
                    call: plannedCall,
                    attempt,
                });
            } catch (error) {
                if (!(error instanceof PhaseBBudgetLimitError)) throw error;
                checkpoint.status = "budget_stopped";
                checkpoint.updatedAt = now().toISOString();
                await params.dependencies.persistCheckpoint(checkpoint);
                return checkpoint;
            }

            const startedAt = now().toISOString();
            callState.attempts = attempt;
            callState.startedAt ??= startedAt;
            callState.error = null;
            try {
                const result = await withTimeout(
                    params.dependencies.executeCall({
                        run: params.run,
                        call: plannedCall,
                        attempt,
                        completedCalls: checkpoint.calls.filter(
                            (item) => item.status === "completed"
                        ),
                    }),
                    timeoutMs
                );
                callState.status = result.status;
                callState.rawOutput = result.rawOutput;
                callState.completedAt = now().toISOString();
                if (
                    plannedCall.role === "advisor_selection" &&
                    result.status === "completed"
                ) {
                    const selected = [
                        ...new Set(result.selectedSpecialists ?? []),
                    ].map((item) => phaseBSpecialistSchema.parse(item));
                    const followUps = buildConditionalFollowUpCalls(
                        params.run.runId,
                        selected
                    );
                    checkpoint.calls.push(
                        ...followUps.map((item) => ({
                            callId: item.callId,
                            role: item.role,
                            specialist: item.specialist,
                            status: "pending" as const,
                            attempts: 0,
                            rawOutput: null,
                            error: null,
                            startedAt: null,
                            completedAt: null,
                        }))
                    );
                }
            } catch (error) {
                callState.status = "technical_failure";
                callState.error = errorMessage(error);
                callState.completedAt = now().toISOString();
            }
            checkpoint.status = finalCheckpointStatus(checkpoint);
            checkpoint.updatedAt = now().toISOString();
            await params.dependencies.persistCheckpoint(checkpoint);

            if (callState.status === "quality_failure") break;
            if (
                callState.status === "technical_failure" &&
                callState.attempts > PHASE_B_TECHNICAL_RETRY_LIMIT
            ) {
                break;
            }
        }
        if (
            callState.status === "technical_failure" ||
            callState.status === "quality_failure"
        ) {
            break;
        }
    }

    checkpoint.status = finalCheckpointStatus(checkpoint);
    checkpoint.updatedAt = now().toISOString();
    await params.dependencies.persistCheckpoint(checkpoint);
    return phaseBCheckpointSchema.parse(checkpoint);
}

export function assertPhaseBBudget(params: {
    recordedCostThb: number;
    reservedNextCallThb: number;
    hardLimitThb?: number;
}): void {
    const hardLimitThb =
        params.hardLimitThb ?? PHASE_B_HARD_LIMIT_THB;
    if (
        params.recordedCostThb < 0 ||
        params.reservedNextCallThb < 0 ||
        !Number.isFinite(params.recordedCostThb) ||
        !Number.isFinite(params.reservedNextCallThb)
    ) {
        throw new Error("Phase B budget inputs must be finite and nonnegative");
    }
    if (
        params.recordedCostThb + params.reservedNextCallThb >
        hardLimitThb
    ) {
        throw new PhaseBBudgetLimitError();
    }
}

export function phaseBRunnerMode(
    value = process.env.WP5_PHASE_B_MODE
): "dry-run" {
    if (!value || value === "dry-run") return "dry-run";
    throw new Error(
        "B2 authorizes dry-run only; live Phase B calls require separate B3 approval"
    );
}
