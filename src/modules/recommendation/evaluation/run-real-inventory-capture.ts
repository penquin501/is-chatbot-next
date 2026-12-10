import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import {
    captureRealInventoryDataset,
} from "./real-inventory-exposure.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

async function main() {
    const capturedAt = new Date().toISOString();
    const datasetId = `wp5-real-inventory-${capturedAt.replace(/[:.]/g, "-")}`;
    const dataset = await captureRealInventoryDataset({
        profiles: SYNTHETIC_PROFILE_DATASET.profiles,
        datasetId,
        capturedAt,
    });
    const directory = path.join(
        process.cwd(),
        "artifacts",
        "experiments",
        "wp5-actual-sale",
        datasetId
    );
    await mkdir(directory, { recursive: true });
    await writeFile(
        path.join(directory, "exposures.json"),
        `${JSON.stringify(dataset, null, 2)}\n`,
        "utf8"
    );
    console.log(JSON.stringify({
        datasetId,
        capturedAt,
        ready: dataset.entries.filter((entry) => entry.status === "ready").length,
        insufficient: dataset.entries.filter(
            (entry) => entry.status === "insufficient_candidates"
        ).length,
        failed: dataset.entries.filter((entry) => entry.status === "failed").length,
        outputDirectory: directory,
    }));
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
