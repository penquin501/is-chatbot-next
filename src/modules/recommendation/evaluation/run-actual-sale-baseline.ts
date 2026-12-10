import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { checkActualSaleStatus } from "./actual-sale-checker.ts";
import { realInventoryDatasetSchema } from "./real-inventory-exposure.ts";

async function main() {
    const exposureFile = process.argv[2];
    if (!exposureFile) {
        throw new Error("usage: run-actual-sale-baseline.ts <exposures.json>");
    }
    const dataset = realInventoryDatasetSchema.parse(
        JSON.parse(await readFile(exposureFile, "utf8"))
    );
    const firstReady = dataset.entries.find((entry) => entry.status === "ready");
    if (!firstReady?.exposure) throw new Error("no ready exposure");
    const realIds = firstReady.exposure.candidates.map(
        (candidate) => candidate.vehicleId
    );
    const result = await checkActualSaleStatus({
        carIds: [...realIds, "CAR-99999"],
    });
    const output = {
        ...result,
        datasetId: dataset.datasetId,
        profileId: firstReady.profileId,
        cohort: [
            { caseId: "A", carId: realIds[0], intendedEvidence: "booked" },
            { caseId: "B", carId: realIds[1], intendedEvidence: "interested" },
            { caseId: "C", carId: realIds[2], intendedEvidence: "presented_only" },
            { caseId: "D", carId: "CAR-99999", intendedEvidence: "negative_control" },
        ],
    };
    const directory = path.dirname(exposureFile);
    await mkdir(directory, { recursive: true });
    await writeFile(
        path.join(directory, "sale-baseline.json"),
        `${JSON.stringify(output, null, 2)}\n`,
        "utf8"
    );
    console.log(JSON.stringify({
        datasetId: dataset.datasetId,
        profileId: firstReady.profileId,
        cohort: output.cohort,
        results: result.results,
        outputDirectory: directory,
    }));
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
