import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
    aggregateBookingIntentFullResults,
    type BookingIntentFullAggregateCell,
} from "./booking-intent-full-aggregate.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

const DATASET_PATH = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    "wp5-actual-sale",
    "wp5-real-inventory-2026-07-30T14-29-20-228Z",
    "exposures.json"
);
const RAW_DIRECTORY = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    "wp5-booking-intent-full-v1",
    "live",
    "raw"
);
const OUTPUT_PATH = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    "wp5-booking-intent-full-v1",
    "live",
    "aggregate.json"
);

async function main() {
    const dataset = JSON.parse(await readFile(DATASET_PATH, "utf8"));
    const rankByProfile = new Map<string, Record<string, number>>();
    for (const entry of dataset.entries) {
        const ranks: Record<string, number> = {};
        for (const candidate of entry.exposure?.candidates ?? []) {
            ranks[candidate.vehicleId] = candidate.displayedRank;
        }
        rankByProfile.set(entry.profileId, ranks);
    }

    const conditions = [
        "no-personalization",
        "current-profile",
        "profile-and-memory",
    ] as const;
    const files = await readdir(RAW_DIRECTORY);
    const cells: BookingIntentFullAggregateCell[] = [];
    for (const profile of SYNTHETIC_PROFILE_DATASET.profiles) {
        for (const conditionId of conditions) {
            const checkpointFile = `${conditionId}__${profile.id}.json.checkpoint.json`;
            if (!files.includes(checkpointFile)) {
                throw new Error(`Missing checkpoint for ${checkpointFile}`);
            }
            const checkpoint = JSON.parse(
                await readFile(path.join(RAW_DIRECTORY, checkpointFile), "utf8")
            );
            const decisions =
                checkpoint.status === "completed"
                    ? (checkpoint.rawOutput?.proposal?.decisions ?? []).map(
                          (d: { vehicleId: string; decision: string }) => ({
                              vehicleId: d.vehicleId,
                              decision: d.decision,
                          })
                      )
                    : null;
            cells.push({
                profileId: profile.id,
                conditionId,
                status: checkpoint.status,
                candidateRanks: rankByProfile.get(profile.id) ?? {},
                decisions,
            });
        }
    }

    const aggregate = aggregateBookingIntentFullResults(cells);
    await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
    await writeFile(
        OUTPUT_PATH,
        `${JSON.stringify(aggregate, null, 2)}\n`,
        "utf8"
    );
    console.log(
        JSON.stringify(
            {
                outputPath: OUTPUT_PATH,
                totalCells: aggregate.totalCells,
                completedCells: aggregate.completedCells,
                excludedCells: aggregate.excludedCells,
                conditions: aggregate.conditions.map((c) => ({
                    conditionId: c.conditionId,
                    activeBookingConversionRate: c.activeBookingConversionRate,
                    bookingAtRank1Rate: c.bookingAtRank1Rate,
                    meanBookedRank: c.meanBookedRank,
                })),
                changedByPersonalizationProfiles: aggregate.profiles.filter(
                    (p) => p.changedByPersonalization
                ).length,
            },
            null,
            2
        )
    );
}

main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "unknown aggregate failure"
    );
    process.exitCode = 1;
});
