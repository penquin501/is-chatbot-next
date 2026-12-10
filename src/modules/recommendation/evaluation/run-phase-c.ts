import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  PHASE_C_CHECKPOINT_VERSION,
  PHASE_C_EXPERIMENT_ID,
  assertPhaseCExperimentIsolation,
  buildPhaseCManifest,
  buildPhaseCSchedule,
  executePhaseCScheduledRun,
  phaseCCheckpointSchema,
  phaseCRunnerMode,
  type PhaseCCheckpoint,
} from "./phase-c-runner.ts";

async function writeJson(filePath: string, value: unknown) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readCheckpoint(filePath: string): Promise<PhaseCCheckpoint | null> {
  try {
    return phaseCCheckpointSchema.parse(JSON.parse(await readFile(filePath, "utf8")));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function main() {
  const mode = phaseCRunnerMode();
  const schedule = buildPhaseCSchedule();
  assertPhaseCExperimentIsolation(schedule);
  const outputDirectory = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    PHASE_C_EXPERIMENT_ID
  );
  const checkpointDirectory = path.join(outputDirectory, "dry-run");
  await mkdir(checkpointDirectory, { recursive: true });
  await writeJson(path.join(outputDirectory, "manifest.json"), {
    ...buildPhaseCManifest(),
    createdAt: new Date().toISOString(),
  });

  let executedCalls = 0;
  let resumedCalls = 0;
  const checkpoints: PhaseCCheckpoint[] = [];
  for (const run of schedule) {
    const checkpointPath = path.join(checkpointDirectory, run.checkpointFile);
    const existing = await readCheckpoint(checkpointPath);
    if (existing?.status === "completed" || existing?.status === "quality_failure") {
      resumedCalls += 1;
    }
    const checkpoint = await executePhaseCScheduledRun({
      run,
      checkpoint: existing,
      async executeCall(currentRun, attempt) {
        executedCalls += 1;
        return {
          status: "completed",
          costThb: 0,
          rawOutput: {
            dryRun: true,
            runId: currentRun.runId,
            callId: currentRun.callId,
            profileSignals: currentRun.availableProfileSignals,
            memorySignals: currentRun.availableMemorySignals,
            candidateExposureKey: currentRun.candidateExposureKey,
            attempt,
          },
        };
      },
      persistCheckpoint(value) {
        return writeJson(checkpointPath, value);
      },
    });
    checkpoints.push(checkpoint);
  }

  const summary = {
    schemaVersion: "wp5-phase-c-dry-run-summary-v1",
    checkpointVersion: PHASE_C_CHECKPOINT_VERSION,
    experimentId: PHASE_C_EXPERIMENT_ID,
    mode,
    generatedAt: new Date().toISOString(),
    providerCalled: false,
    budgetSpentThb: 0,
    plannedConversations: schedule.length,
    completedConversations: checkpoints.filter((item) => item.status === "completed").length,
    executedCalls,
    resumedCalls,
    accessIsolationPassed: true,
    candidateExposureParityPassed: true,
    status: checkpoints.every((item) => item.status === "completed")
      ? "complete"
      : "incomplete",
  };
  await writeJson(path.join(outputDirectory, "dry-run-summary.json"), summary);
  console.log(JSON.stringify(summary));
}

main().catch((error) => {
  console.error(JSON.stringify({
    name: error instanceof Error ? error.name : "Error",
    message: error instanceof Error ? error.message : "unknown failure",
  }));
  process.exitCode = 1;
});

