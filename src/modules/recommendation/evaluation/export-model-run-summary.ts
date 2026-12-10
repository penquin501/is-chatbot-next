import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { getDatabase } from "../../../lib/database.ts";
import { loadModelRunSummary } from "./model-run-summary.ts";

function safeExperimentId(value: string): string {
    const normalized = value.trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(normalized)) {
        throw new Error("invalid experiment id");
    }
    return normalized;
}

async function main() {
    const experimentId = safeExperimentId(
        process.argv[2] ?? process.env.MODEL_RUN_EXPERIMENT_ID ?? ""
    );
    const database = getDatabase();
    try {
        const summary = await loadModelRunSummary({
            database,
            experimentId,
        });
        const outputDirectory = path.join(
            process.cwd(),
            "artifacts",
            "model-runs",
            experimentId
        );
        const outputPath = path.join(outputDirectory, "summary.json");
        await mkdir(outputDirectory, { recursive: true });
        await writeFile(
            outputPath,
            `${JSON.stringify(summary, null, 2)}\n`,
            "utf8"
        );
        console.log(outputPath);
    } finally {
        await database.end();
    }
}

main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "summary export failed"
    );
    process.exitCode = 1;
});
