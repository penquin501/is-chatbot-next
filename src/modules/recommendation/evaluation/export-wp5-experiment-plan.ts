import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { WP5_EXPERIMENT_PLAN } from "./wp5-experiment-plan.ts";

async function main() {
    const outputDirectory = path.join(
        process.cwd(),
        "artifacts",
        "experiment-plans",
        WP5_EXPERIMENT_PLAN.protocolVersion
    );
    const outputPath = path.join(outputDirectory, "plan.json");
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(
        outputPath,
        `${JSON.stringify(WP5_EXPERIMENT_PLAN, null, 2)}\n`,
        "utf8"
    );
    console.log(outputPath);
}

main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "experiment plan export failed"
    );
    process.exitCode = 1;
});
