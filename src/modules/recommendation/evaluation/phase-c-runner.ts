import { z } from "zod";

import {
  PHASE_C_FIXTURES,
  PHASE_C_MATRIX,
  PHASE_C_MODEL,
  PHASE_C_PERSONALIZATION_CONTRACT_VERSION,
  PHASE_C_RUBRIC_VERSION,
  type PhaseCRunCell,
} from "./phase-c-personalization-contract.ts";

export const PHASE_C_EXPERIMENT_ID =
  "wp5-c-personalization-comparison-v1";
export const PHASE_C_RUNNER_VERSION = "wp5-phase-c-runner-v1";
export const PHASE_C_CHECKPOINT_VERSION = "wp5-phase-c-checkpoint-v1";
export const PHASE_C_TIMEOUT_MS = 120_000;
export const PHASE_C_TECHNICAL_RETRY_LIMIT = 1;
export const PHASE_C_QUALITY_RETRY_LIMIT = 0;
export const PHASE_C_HARD_LIMIT_THB = 600;

export type PhaseCScheduledRun = PhaseCRunCell & {
  order: number;
  callId: string;
  checkpointFile: string;
};

const terminalStatuses = new Set(["completed", "quality_failure"]);

export const phaseCCheckpointSchema = z.object({
  schemaVersion: z.literal(PHASE_C_CHECKPOINT_VERSION),
  runnerVersion: z.literal(PHASE_C_RUNNER_VERSION),
  experimentId: z.literal(PHASE_C_EXPERIMENT_ID),
  runId: z.string().min(1),
  callId: z.string().min(1),
  profileId: z.string().min(1),
  conditionId: z.enum([
    "no-personalization",
    "current-profile",
    "profile-and-memory",
  ]),
  sharedInputKey: z.string().min(1),
  candidateExposureKey: z.string().min(1),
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
}).strict();

export type PhaseCCheckpoint = z.infer<typeof phaseCCheckpointSchema>;

export class PhaseCBudgetLimitError extends Error {
  constructor() {
    super("Phase C hard budget limit would be exceeded");
    this.name = "PhaseCBudgetLimitError";
  }
}

export class PhaseCTimeoutError extends Error {
  constructor() {
    super("Phase C model call timed out");
    this.name = "PhaseCTimeoutError";
  }
}

export function phaseCRunnerMode(value = process.argv[2]): "dry-run" {
  const mode = value ?? "dry-run";
  if (mode !== "dry-run") {
    throw new Error("Phase C C2 permits dry-run only");
  }
  return mode;
}

export function buildPhaseCSchedule(): PhaseCScheduledRun[] {
  return PHASE_C_MATRIX.map((cell, index) => ({
    ...cell,
    order: index + 1,
    callId: `${cell.runId}__01__personalization`,
    checkpointFile: `${cell.conditionId}__${cell.profileId}.json`,
  }));
}

export function assertPhaseCExperimentIsolation(
  schedule: PhaseCScheduledRun[]
): void {
  if (schedule.length !== 24) {
    throw new Error("Phase C schedule must contain exactly 24 cells");
  }
  for (const fixture of PHASE_C_FIXTURES) {
    const runs = schedule.filter((run) => run.profileId === fixture.profileId);
    if (runs.length !== 3) {
      throw new Error(`Phase C profile ${fixture.profileId} must have 3 conditions`);
    }
    for (const run of runs) {
      if (
        run.sharedInputKey !== fixture.sharedInputKey ||
        run.candidateExposureKey !== fixture.candidateExposureKey ||
        JSON.stringify(run.candidateIds) !== JSON.stringify(fixture.candidateIds) ||
        JSON.stringify(run.userMessages) !== JSON.stringify(fixture.userMessages) ||
        run.provider !== PHASE_C_MODEL.provider ||
        run.model !== PHASE_C_MODEL.model
      ) {
        throw new Error(`Phase C parity violation in ${run.runId}`);
      }
      const expectedProfile =
        run.conditionId === "no-personalization"
          ? []
          : fixture.confirmedProfileSignals;
      const expectedMemory =
        run.conditionId === "profile-and-memory"
          ? fixture.eligibleMemorySignals
          : [];
      if (
        JSON.stringify(run.availableProfileSignals) !== JSON.stringify(expectedProfile) ||
        JSON.stringify(run.availableMemorySignals) !== JSON.stringify(expectedMemory)
      ) {
        throw new Error(`Phase C access violation in ${run.runId}`);
      }
    }
  }
}

export function buildPhaseCManifest() {
  const schedule = buildPhaseCSchedule();
  assertPhaseCExperimentIsolation(schedule);
  return {
    schemaVersion: "wp5-phase-c-manifest-v1",
    runnerVersion: PHASE_C_RUNNER_VERSION,
    experimentId: PHASE_C_EXPERIMENT_ID,
    personalizationContractVersion: PHASE_C_PERSONALIZATION_CONTRACT_VERSION,
    rubricVersion: PHASE_C_RUBRIC_VERSION,
    provider: PHASE_C_MODEL.provider,
    model: PHASE_C_MODEL.model,
    executionMode: "dry-run",
    plannedConversations: schedule.length,
    plannedCalls: schedule.length,
    parameters: {
      timeoutMs: PHASE_C_TIMEOUT_MS,
      technicalRetryLimit: PHASE_C_TECHNICAL_RETRY_LIMIT,
      qualityRetryLimit: PHASE_C_QUALITY_RETRY_LIMIT,
      hardLimitThb: PHASE_C_HARD_LIMIT_THB,
    },
    storesContentInSupabase: false,
    schedule: schedule.map(({ userMessages, ...run }) => ({
      ...run,
      userMessageCount: userMessages.length,
    })),
  };
}

export function createPhaseCCheckpoint(
  run: PhaseCScheduledRun,
  now = new Date()
): PhaseCCheckpoint {
  const timestamp = now.toISOString();
  return phaseCCheckpointSchema.parse({
    schemaVersion: PHASE_C_CHECKPOINT_VERSION,
    runnerVersion: PHASE_C_RUNNER_VERSION,
    experimentId: PHASE_C_EXPERIMENT_ID,
    runId: run.runId,
    callId: run.callId,
    profileId: run.profileId,
    conditionId: run.conditionId,
    sharedInputKey: run.sharedInputKey,
    candidateExposureKey: run.candidateExposureKey,
    status: "pending",
    attempts: 0,
    rawOutput: null,
    error: null,
    costThb: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new PhaseCTimeoutError()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function executePhaseCScheduledRun(params: {
  run: PhaseCScheduledRun;
  checkpoint?: PhaseCCheckpoint | null;
  spentThb?: number;
  estimatedNextCallThb?: number;
  hardLimitThb?: number;
  timeoutMs?: number;
  executeCall(run: PhaseCScheduledRun, attempt: number): Promise<{
    status: "completed" | "quality_failure";
    rawOutput: unknown;
    costThb?: number;
  }>;
  persistCheckpoint(checkpoint: PhaseCCheckpoint): Promise<void> | void;
}): Promise<PhaseCCheckpoint> {
  const { run } = params;
  let checkpoint = params.checkpoint
    ? phaseCCheckpointSchema.parse(params.checkpoint)
    : createPhaseCCheckpoint(run);
  if (
    checkpoint.runId !== run.runId ||
    checkpoint.callId !== run.callId ||
    checkpoint.sharedInputKey !== run.sharedInputKey ||
    checkpoint.candidateExposureKey !== run.candidateExposureKey
  ) {
    throw new Error(`Phase C checkpoint does not match ${run.runId}`);
  }
  if (terminalStatuses.has(checkpoint.status)) return checkpoint;
  if (
    (params.spentThb ?? 0) + (params.estimatedNextCallThb ?? 0) >
    (params.hardLimitThb ?? PHASE_C_HARD_LIMIT_THB)
  ) {
    checkpoint = {
      ...checkpoint,
      status: "budget_stopped",
      error: new PhaseCBudgetLimitError().message,
      updatedAt: new Date().toISOString(),
    };
    await params.persistCheckpoint(checkpoint);
    return checkpoint;
  }
  while (checkpoint.attempts <= PHASE_C_TECHNICAL_RETRY_LIMIT) {
    const attempt = checkpoint.attempts + 1;
    try {
      const result = await withTimeout(
        params.executeCall(run, attempt),
        params.timeoutMs ?? PHASE_C_TIMEOUT_MS
      );
      checkpoint = phaseCCheckpointSchema.parse({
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
      checkpoint = phaseCCheckpointSchema.parse({
        ...checkpoint,
        status: "technical_failure",
        attempts: attempt,
        error: error instanceof Error ? error.message : "unknown technical failure",
        updatedAt: new Date().toISOString(),
      });
      await params.persistCheckpoint(checkpoint);
      if (attempt > PHASE_C_TECHNICAL_RETRY_LIMIT) return checkpoint;
    }
  }
  return checkpoint;
}
