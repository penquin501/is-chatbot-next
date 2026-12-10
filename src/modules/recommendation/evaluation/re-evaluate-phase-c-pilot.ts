import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  PHASE_C_OBSERVATION_NORMALIZATION_VERSION,
  buildPhaseCPilotEvaluation,
  phaseCLiveOutputSchema,
} from "./phase-c-live.ts";
import { PHASE_C_FIXTURES } from "./phase-c-personalization-contract.ts";
import {
  buildPhaseCSchedule,
  phaseCCheckpointSchema,
  type PhaseCCheckpoint,
} from "./phase-c-runner.ts";

const EXPERIMENT_ID =
  process.env.WP5_PHASE_C_REEVALUATE_EXPERIMENT ??
  "wp5-c-personalization-pilot-v1";

type StoredPilotResult = {
  runId: string;
  profileId: string;
  checkpoint: PhaseCCheckpoint;
  metrics: Array<{ latency_ms: number }>;
  estimatedCostThb: number;
  [key: string]: unknown;
};

async function main() {
  const directory = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    EXPERIMENT_ID
  );
  const original = JSON.parse(
    await readFile(path.join(directory, "summary.json"), "utf8")
  ) as {
    results: StoredPilotResult[];
    [key: string]: unknown;
  };
  const schedule = buildPhaseCSchedule();
  const results = original.results.map((result) => {
    const run = schedule.find((item) => item.runId === result.runId);
    const fixture = PHASE_C_FIXTURES.find(
      (item) => item.profileId === result.profileId
    );
    if (!run || !fixture) throw new Error(`Missing run fixture ${result.runId}`);
    const output = phaseCLiveOutputSchema.parse(result.checkpoint.rawOutput);
    const invalidAccess =
      output.usedProfileSignals.some(
        (signal) => !run.availableProfileSignals.includes(signal)
      ) ||
      output.usedMemorySignals.some(
        (signal) => !run.availableMemorySignals.includes(signal)
      );
    const correctedCheckpoint = phaseCCheckpointSchema.parse({
      ...result.checkpoint,
      status: invalidAccess ? "quality_failure" : "completed",
    });
    return {
      ...result,
      checkpoint: correctedCheckpoint,
      evaluation: buildPhaseCPilotEvaluation({
        run,
        fixture,
        checkpoint: correctedCheckpoint,
        modelCalls: result.metrics.length,
        latencyMs: result.metrics.reduce(
          (sum: number, row: { latency_ms: number }) => sum + row.latency_ms,
          0
        ),
        estimatedCostThb: result.estimatedCostThb,
      }),
    };
  });
  const corrected = {
    ...original,
    schemaVersion: "wp5-phase-c-summary-re-evaluated-v4",
    generatedAt: new Date().toISOString(),
    providerRerun: false,
    sourceSummary: "summary.json",
    observationNormalizationVersion:
      PHASE_C_OBSERVATION_NORMALIZATION_VERSION,
    completedConversations: results.filter(
      (item) => item.checkpoint.status === "completed"
    ).length,
    qualityFailureConversations: results.filter(
      (item) => item.checkpoint.status === "quality_failure"
    ).length,
    results,
  };
  await writeFile(
    path.join(directory, "summary-re-evaluated-v4.json"),
    `${JSON.stringify(corrected, null, 2)}\n`,
    "utf8"
  );
  console.log(JSON.stringify({
    experimentId: EXPERIMENT_ID,
    providerRerun: false,
    completedConversations: corrected.completedConversations,
    qualityFailureConversations: corrected.qualityFailureConversations,
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "unknown failure");
  process.exitCode = 1;
});
