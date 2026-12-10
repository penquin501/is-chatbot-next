import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { buildBookingIntentFullDryRun } from "./booking-intent-full-dry-run.ts";

const sourcePath = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    "wp5-actual-sale",
    "wp5-real-inventory-2026-07-30T14-29-20-228Z",
    "exposures.json"
);
const outputDirectory = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    "wp5-booking-intent-full-v1",
    "dry-run"
);

async function main() {
    const dataset = JSON.parse(await readFile(sourcePath, "utf8"));
    const manifest = buildBookingIntentFullDryRun(
        dataset,
        new Date().toISOString()
    );
    await mkdir(outputDirectory, { recursive: true });
    const outputPath = path.join(outputDirectory, "manifest.json");
    await writeFile(
        outputPath,
        `${JSON.stringify(manifest, null, 2)}\n`,
        "utf8"
    );
    console.log(
        JSON.stringify({
            outputPath,
            plannedCells: manifest.plannedCells,
            readyCells: manifest.readyCells,
            blockedCells: manifest.blockedCells,
            providerCalls: manifest.providerCalls,
            costThb: manifest.costThb,
        })
    );
}

main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "unknown dry-run failure"
    );
    process.exitCode = 1;
});
