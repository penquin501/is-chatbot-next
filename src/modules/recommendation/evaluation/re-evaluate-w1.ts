import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
    reEvaluatePhaseARunResult,
    type PhaseAPilotRunResult,
} from "./phase-a-pilot.ts";

const sourceArtifactId =
    process.env.W1_SOURCE_ARTIFACT_ID?.trim() ||
    "post-wp6-w1-understanding-v2";
const outputArtifactId =
    process.env.W1_REEVALUATED_ARTIFACT_ID?.trim() ||
    "post-wp6-w1-understanding-v2-state-evidence-v1";

async function main() {
    const sourcePath = path.join(
        process.cwd(),
        "artifacts",
        "w1",
        sourceArtifactId,
        "report.json"
    );
    const outputDirectory = path.join(
        process.cwd(),
        "artifacts",
        "w1",
        outputArtifactId
    );
    await mkdir(outputDirectory, { recursive: true });

    const source = JSON.parse(await readFile(sourcePath, "utf8")) as {
        schemaVersion: string;
        protocolVersion: string;
        evidenceSchemaVersion: string;
        provider: string;
        model: string;
        results: Array<{
            profileId: string;
            caseType: "requirement" | "intent";
            turnIndex?: number;
            result: unknown;
        }>;
    };

    const results = source.results.map((item) => {
        if (item.caseType !== "requirement") return item;
        return {
            ...item,
            result: reEvaluatePhaseARunResult(
                item.result as PhaseAPilotRunResult
            ),
        };
    });
    const report = {
        schemaVersion: "post-wp6-w1-re-evaluated-report-v1",
        sourceArtifactId,
        experimentId: outputArtifactId,
        protocolVersion: source.protocolVersion,
        evidenceSchemaVersion: source.evidenceSchemaVersion,
        runtime: source.schemaVersion,
        provider: source.provider,
        model: source.model,
        providerCalled: false,
        reEvaluationOnly: true,
        results,
    };
    const outputPath = path.join(outputDirectory, "report.json");
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(
        JSON.stringify({
            sourceArtifactId,
            outputArtifactId,
            resultCount: results.length,
            providerCalled: false,
            outputPath,
        })
    );
}

void main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
