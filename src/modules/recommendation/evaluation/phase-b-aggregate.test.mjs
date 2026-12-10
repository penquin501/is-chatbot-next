import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { aggregatePhaseBResult } from "./phase-b-aggregate.ts";
import { PHASE_B_RESULT } from "./phase-b-result.ts";

test("aggregates the preserved 24-cell B4 result without provider rerun", async () => {
    const stored = JSON.parse(
        await readFile(
            "artifacts/experiments/wp5-b-full-v1/summary-re-evaluated-v3.json",
            "utf8"
        )
    );
    const result = aggregatePhaseBResult(stored);
    assert.equal(result.providerRerun, false);
    assert.equal(result.completedConversations, 24);
    assert.equal(result.responseQualityPassed, 24);
    assert.equal(result.allDimensionsPassed, 20);
    assert.equal(result.specialistSelectionFindings.length, 4);
    assert.deepEqual(
        result.conditions.map((item) => ({
            id: item.id,
            all: item.allDimensionsPassed,
            quality: item.responseQualityPassed,
            calls: item.modelCalls,
            latencyMs: item.latencyMs,
            costThb: item.costThb,
        })),
        PHASE_B_RESULT.conditions.map((item) => ({
            id: item.id,
            all: item.allDimensionsPassed,
            quality: item.responseQualityPassed,
            calls: item.modelCalls,
            latencyMs: item.latencyMs,
            costThb: item.costThb,
        }))
    );
});

test("reports conditional efficiency separately from selection compliance", async () => {
    const stored = JSON.parse(
        await readFile(
            "artifacts/experiments/wp5-b-full-v1/summary-re-evaluated-v3.json",
            "utf8"
        )
    );
    const result = aggregatePhaseBResult(stored);
    assert.deepEqual(
        result.conditionalVsFull,
        PHASE_B_RESULT.conditionalVsFull
    );
    assert.equal(result.conditionalVsFull.responseQualityRetentionPercent, 100);
    assert.equal(result.conditionalVsFull.allDimensionsRetentionPercent, 50);
    assert.ok(result.conditionalVsFull.modelCallReductionPercent > 0);
    assert.ok(result.conditionalVsFull.costReductionPercent > 0);
});

test("checked-in B5 artifact remains traceable to the v3 source", async () => {
    const stored = JSON.parse(
        await readFile(
            "artifacts/experiments/wp5-b-full-v1/summary-re-evaluated-v3.json",
            "utf8"
        )
    );
    const artifact = JSON.parse(
        await readFile(
            "artifacts/experiments/wp5-b-full-v1/aggregate-v1.json",
            "utf8"
        )
    );
    const result = aggregatePhaseBResult(stored);
    assert.equal(artifact.sourceExperimentId, result.sourceExperimentId);
    assert.equal(artifact.sourceArtifact, result.sourceArtifact);
    assert.equal(artifact.providerRerun, false);
    assert.equal(artifact.completedConversations, result.completedConversations);
    assert.equal(artifact.responseQualityPassed, result.responseQualityPassed);
    assert.equal(artifact.allDimensionsPassed, result.allDimensionsPassed);
    assert.equal(artifact.modelCalls, result.modelCalls);
    assert.equal(artifact.totalCostThb, result.totalCostThb);
    assert.deepEqual(artifact.conditionalVsFull, result.conditionalVsFull);
});

test("rejects an incomplete or provider-rerun summary", async () => {
    const stored = JSON.parse(
        await readFile(
            "artifacts/experiments/wp5-b-full-v1/summary-re-evaluated-v3.json",
            "utf8"
        )
    );
    assert.throws(
        () =>
            aggregatePhaseBResult({
                ...stored,
                completedConversations: 23,
            }),
        /24-cell/
    );
    assert.throws(
        () =>
            aggregatePhaseBResult({
                ...stored,
                providerRerun: true,
            }),
        /provider-free/
    );
});
