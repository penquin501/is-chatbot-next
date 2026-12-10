import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { buildPhaseBSchedule } from "./phase-b-runner.ts";
import {
    buildPhaseBPilotEvaluation,
    PHASE_B_OBSERVATION_NORMALIZATION_VERSION,
} from "./phase-b-live.ts";

const experimentId = process.argv[2] ?? "wp5-b-pilot-v2";

async function main() {
    const directory = path.join(
        process.cwd(),
        "artifacts",
        "experiments",
        experimentId
    );
    const summary = JSON.parse(
        await readFile(path.join(directory, "summary.json"), "utf8")
    ) as { results: Array<Record<string, unknown>> };
    const schedule = buildPhaseBSchedule();
    const results = summary.results.map((stored) => {
        const run = schedule.find(
            (item) =>
                item.profileId === stored.profileId &&
                item.conditionId === stored.conditionId
        );
        if (!run) throw new Error("Stored Phase B run no longer matches schedule");
        const evaluated = buildPhaseBPilotEvaluation({
            run,
            checkpoint: stored.checkpoint as never,
            estimatedCostThb: Number(stored.estimatedCostThb ?? 0),
        });
        return {
            ...stored,
            originalEvaluation: stored.evaluation,
            evaluatorNormalizationVersion:
                PHASE_B_OBSERVATION_NORMALIZATION_VERSION,
            ...evaluated,
        };
    });
    const output = {
        ...summary,
        schemaVersion: "wp5-phase-b-pilot-summary-reevaluated-v1",
        reEvaluatedAt: new Date().toISOString(),
        providerRerun: false,
        results,
    };
    const outputPath = path.join(directory, "summary-re-evaluated-v3.json");
    await writeFile(
        outputPath,
        `${JSON.stringify(output, null, 2)}\n`,
        "utf8"
    );
    console.log(
        JSON.stringify({
            experimentId,
            conversations: results.length,
            providerRerun: false,
            outputPath,
        })
    );
}

main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "re-evaluation failed"
    );
    process.exitCode = 1;
});
