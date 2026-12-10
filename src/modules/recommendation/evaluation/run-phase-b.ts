import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
    PHASE_B_CHECKPOINT_VERSION,
    PHASE_B_EXPERIMENT_ID,
    buildPhaseBManifest,
    buildPhaseBSchedule,
    executePhaseBScheduledRun,
    phaseBCheckpointSchema,
    phaseBRunnerMode,
    type PhaseBCheckpoint,
} from "./phase-b-runner.ts";

async function writeJson(filePath: string, value: unknown) {
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readCheckpoint(
    filePath: string
): Promise<PhaseBCheckpoint | null> {
    try {
        return phaseBCheckpointSchema.parse(
            JSON.parse(await readFile(filePath, "utf8"))
        );
    } catch (error) {
        if (
            error &&
            typeof error === "object" &&
            "code" in error &&
            error.code === "ENOENT"
        ) {
            return null;
        }
        throw error;
    }
}

async function main() {
    const mode = phaseBRunnerMode();
    const outputDirectory = path.join(
        process.cwd(),
        "artifacts",
        "experiments",
        PHASE_B_EXPERIMENT_ID
    );
    const dryRunDirectory = path.join(outputDirectory, "dry-run-v2");
    await mkdir(dryRunDirectory, { recursive: true });

    const manifest = {
        ...buildPhaseBManifest(),
        executionMode: mode,
        createdAt: new Date().toISOString(),
    };
    await writeJson(path.join(outputDirectory, "manifest.json"), manifest);

    const schedule = buildPhaseBSchedule();
    const checkpoints: PhaseBCheckpoint[] = [];
    let resumedCalls = 0;
    for (const run of schedule) {
        const checkpointPath = path.join(
            dryRunDirectory,
            run.checkpointFile
        );
        const existing = await readCheckpoint(checkpointPath);
        resumedCalls +=
            existing?.calls.filter(
                (item) =>
                    item.status === "completed" ||
                    item.status === "quality_failure"
            ).length ?? 0;
        const checkpoint = await executePhaseBScheduledRun({
            run,
            checkpoint: existing,
            dependencies: {
                beforeCall() {
                    // B2 dry-run has no paid call and no provider access.
                },
                async executeCall({ run: scheduled, call, attempt }) {
                    return {
                        status: "completed",
                        ...(call.role === "advisor_selection"
                            ? {
                                  selectedSpecialists:
                                      scheduled.fixture
                                          .expectedConditionalSpecialists,
                              }
                            : {}),
                        rawOutput: {
                            dryRun: true,
                            profileId: scheduled.profileId,
                            conditionId: scheduled.conditionId,
                            sharedInputKey: scheduled.sharedInputKey,
                            callId: call.callId,
                            role: call.role,
                            specialist: call.specialist,
                            attempt,
                        },
                    };
                },
                async persistCheckpoint(value) {
                    await writeJson(checkpointPath, value);
                },
            },
        });
        checkpoints.push(checkpoint);
    }

    const summary = {
        schemaVersion: "wp5-phase-b-dry-run-summary-v1",
        checkpointVersion: PHASE_B_CHECKPOINT_VERSION,
        experimentId: PHASE_B_EXPERIMENT_ID,
        mode,
        generatedAt: new Date().toISOString(),
        providerCalled: false,
        budgetSpentThb: 0,
        plannedConversations: schedule.length,
        completedConversations: checkpoints.filter(
            (item) => item.status === "completed"
        ).length,
        expectedDryRunCalls: buildPhaseBManifest().expectedDryRunCalls,
        completedCalls: checkpoints.reduce(
            (sum, checkpoint) =>
                sum +
                checkpoint.calls.filter(
                    (item) => item.status === "completed"
                ).length,
            0
        ),
        resumedCalls,
        status: checkpoints.every(
            (item) => item.status === "completed"
        )
            ? "complete"
            : "incomplete",
    };
    await writeJson(
        path.join(outputDirectory, "dry-run-summary.json"),
        summary
    );
    console.log(JSON.stringify(summary));
}

main().catch((error) => {
    console.error(
        JSON.stringify({
            name: error instanceof Error ? error.name : "Error",
            message:
                error instanceof Error ? error.message : "unknown failure",
        })
    );
    process.exitCode = 1;
});
