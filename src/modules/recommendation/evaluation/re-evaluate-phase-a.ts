import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { PHASE_A_EXPERIMENT_ID } from "./phase-a-full-run.ts";
import {
    reEvaluatePhaseARunResult,
    type PhaseAPilotRunResult,
} from "./phase-a-pilot.ts";

async function main() {
    const rawDirectory = path.join(
        process.cwd(),
        "artifacts",
        "experiments",
        PHASE_A_EXPERIMENT_ID,
        "raw"
    );
    const files = (await readdir(rawDirectory))
        .filter((file) => file.endsWith(".json"))
        .sort();
    let changed = 0;
    let passed = 0;
    for (const file of files) {
        const filePath = path.join(rawDirectory, file);
        const result = JSON.parse(
            await readFile(filePath, "utf8")
        ) as PhaseAPilotRunResult;
        const reEvaluated = reEvaluatePhaseARunResult(result);
        if (JSON.stringify(result) !== JSON.stringify(reEvaluated)) changed += 1;
        if (reEvaluated.evaluation.passed) passed += 1;
        await writeFile(
            filePath,
            `${JSON.stringify(reEvaluated, null, 2)}\n`,
            "utf8"
        );
    }
    console.log(JSON.stringify({ files: files.length, changed, passed }));
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
