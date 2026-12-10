import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
    assertBookingIntentFullDryRun,
    buildBookingIntentFullDryRun,
} from "./booking-intent-full-dry-run.ts";

const datasetPath =
    "artifacts/experiments/wp5-actual-sale/wp5-real-inventory-2026-07-30T10-19-02-178Z/exposures.json";

async function dataset() {
    return JSON.parse(await readFile(datasetPath, "utf8"));
}

test("builds all 24 profiles by three conditions without provider calls", async () => {
    const manifest = buildBookingIntentFullDryRun(
        await dataset(),
        "2026-07-30T13:00:00.000Z"
    );
    assert.equal(manifest.plannedProfiles, 24);
    assert.equal(manifest.plannedConditions, 3);
    assert.equal(manifest.plannedCells, 72);
    assert.equal(manifest.readyCells, 66);
    assert.equal(manifest.blockedCells, 6);
    assert.equal(manifest.providerCalls, 0);
    assert.equal(manifest.costThb, 0);
});

test("reuses one exposure across all conditions and isolates access", async () => {
    const manifest = buildBookingIntentFullDryRun(
        await dataset(),
        "2026-07-30T13:00:00.000Z"
    );
    assert.doesNotThrow(() =>
        assertBookingIntentFullDryRun(manifest.cells)
    );
    const profile = manifest.cells.filter(
        (cell) => cell.profileId === "SP-R-02"
    );
    assert.equal(new Set(profile.map((cell) => cell.exposureId)).size, 1);
    assert.deepEqual(profile[0].availableProfileSignals, []);
    assert.deepEqual(profile[0].availableMemorySignals, []);
    assert.ok(profile[1].availableProfileSignals.length > 0);
    assert.deepEqual(profile[1].availableMemorySignals, []);
    assert.ok(profile[2].availableMemorySignals.length > 0);
});

test("blocks all three conditions when real inventory is insufficient", async () => {
    const manifest = buildBookingIntentFullDryRun(
        await dataset(),
        "2026-07-30T13:00:00.000Z"
    );
    const blocked = manifest.cells.filter(
        (cell) => cell.executionStatus !== "ready"
    );
    assert.deepEqual(
        [...new Set(blocked.map((cell) => cell.profileId))],
        ["SP-S-06", "SP-C-02"]
    );
    assert.ok(blocked.every((cell) => cell.candidateIds.length === 0));
});

test("detects candidate drift across personalization conditions", async () => {
    const manifest = buildBookingIntentFullDryRun(
        await dataset(),
        "2026-07-30T13:00:00.000Z"
    );
    const drift = structuredClone(manifest.cells);
    drift[1].candidateIds[0] = "different-car";
    assert.throws(
        () => assertBookingIntentFullDryRun(drift),
        /candidate parity violation/
    );
});
