import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import { validateSyntheticProfileDataset } from "./synthetic-profile-validator.ts";

async function main() {
    const report = validateSyntheticProfileDataset(SYNTHETIC_PROFILE_DATASET);
    const outputDirectory = path.join(
        process.cwd(),
        "artifacts",
        "synthetic-profiles",
        SYNTHETIC_PROFILE_DATASET.datasetVersion
    );
    const outputPath = path.join(outputDirectory, "validation-report.json");
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(
        outputPath,
        `${JSON.stringify(report, null, 2)}\n`,
        "utf8"
    );
    console.log(outputPath);
    if (!report.valid) process.exitCode = 1;
}

main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "validation export failed"
    );
    process.exitCode = 1;
});
