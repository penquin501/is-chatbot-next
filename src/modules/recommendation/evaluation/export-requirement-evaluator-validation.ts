import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { buildRequirementEvaluatorValidation } from "./requirement-understanding-validation.ts";

async function main() {
    const report = buildRequirementEvaluatorValidation();
    const outputDirectory = path.join(
        process.cwd(),
        "artifacts",
        "requirement-understanding",
        report.evaluatorVersion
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
        error instanceof Error ? error.message : "evaluator export failed"
    );
    process.exitCode = 1;
});
