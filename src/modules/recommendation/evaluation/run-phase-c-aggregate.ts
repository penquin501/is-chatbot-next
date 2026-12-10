import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  aggregatePhaseCResults,
  type PhaseCAggregateInput,
} from "./phase-c-aggregate.ts";

async function readSummary(experimentId: string) {
  const filePath = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    experimentId,
    "summary-re-evaluated-v4.json"
  );
  return JSON.parse(await readFile(filePath, "utf8")) as {
    providerRerun: boolean;
    results: PhaseCAggregateInput[];
  };
}

async function main() {
  const pilot = await readSummary("wp5-c-personalization-pilot-v2");
  const full = await readSummary("wp5-c-personalization-full-v1");
  if (pilot.providerRerun || full.providerRerun) {
    throw new Error("Phase C corrected summaries must not rerun providers");
  }
  const aggregate = {
    ...aggregatePhaseCResults([...pilot.results, ...full.results]),
    generatedAt: new Date().toISOString(),
    sourceExperiments: [
      "wp5-c-personalization-pilot-v2",
      "wp5-c-personalization-full-v1",
    ],
    observationNormalizationVersion:
      "wp5-phase-c-observation-normalization-v4",
  };
  const outputPath = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    "wp5-c-personalization-comparison-v1",
    "aggregate-v1.json"
  );
  await writeFile(outputPath, `${JSON.stringify(aggregate, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    conversations: aggregate.conversations,
    profiles: aggregate.profiles,
    outputPath,
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "unknown failure");
  process.exitCode = 1;
});

