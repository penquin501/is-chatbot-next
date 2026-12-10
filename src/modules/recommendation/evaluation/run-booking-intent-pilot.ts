import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
    BOOKING_INTENT_CHECKPOINT_VERSION,
    BOOKING_INTENT_EXPERIMENT_ID,
    assertBookingIntentIsolation,
    bookingIntentCheckpointSchema,
    bookingIntentRunnerMode,
    buildBookingIntentManifest,
    buildBookingIntentSchedule,
    executeBookingIntentRun,
    type BookingIntentCheckpoint,
} from "./booking-intent-runner.ts";

async function writeJson(filePath: string, value: unknown) {
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readCheckpoint(
    filePath: string
): Promise<BookingIntentCheckpoint | null> {
    try {
        return bookingIntentCheckpointSchema.parse(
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
    const mode = bookingIntentRunnerMode();
    const schedule = buildBookingIntentSchedule();
    assertBookingIntentIsolation(schedule);
    const outputDirectory = path.join(
        process.cwd(),
        "artifacts",
        "experiments",
        BOOKING_INTENT_EXPERIMENT_ID
    );
    const checkpointDirectory = path.join(outputDirectory, "dry-run");
    await mkdir(checkpointDirectory, { recursive: true });
    await writeJson(
        path.join(outputDirectory, "manifest.json"),
        buildBookingIntentManifest()
    );

    let executedCalls = 0;
    let resumedCalls = 0;
    const checkpoints: BookingIntentCheckpoint[] = [];
    for (const run of schedule) {
        const checkpointPath = path.join(
            checkpointDirectory,
            run.checkpointFile
        );
        const existing = await readCheckpoint(checkpointPath);
        if (
            existing?.status === "completed" ||
            existing?.status === "quality_failure"
        ) {
            resumedCalls += 1;
        }
        const checkpoint = await executeBookingIntentRun({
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
                        exposureId: currentRun.exposure.exposureId,
                        candidateIds: currentRun.exposure.candidates.map(
                            (item) => item.vehicleId
                        ),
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
        schemaVersion: "wp5-booking-intent-dry-run-summary-v1",
        checkpointVersion: BOOKING_INTENT_CHECKPOINT_VERSION,
        experimentId: BOOKING_INTENT_EXPERIMENT_ID,
        mode,
        generatedAt: new Date().toISOString(),
        providerCalled: false,
        budgetSpentThb: 0,
        plannedConversations: schedule.length,
        completedConversations: checkpoints.filter(
            (item) => item.status === "completed"
        ).length,
        executedCalls,
        resumedCalls,
        accessIsolationPassed: true,
        candidateExposureParityPassed: true,
        status: checkpoints.every((item) => item.status === "completed")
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

