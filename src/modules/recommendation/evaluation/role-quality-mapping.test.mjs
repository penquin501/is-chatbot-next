import assert from "node:assert/strict";
import test from "node:test";

import {
    aggregateRoleQualityMapping,
    mapBlindHumanReview,
} from "./role-quality-mapping.ts";

test("maps blind key metadata to human labels without exposing provider data to review", () => {
    const rows = mapBlindHumanReview({
        keyEntries: [
            {
                sampleId: "BR-001",
                provider: "openai",
                model: "gpt-6.1-terra",
                candidateId: "openai-terra",
                callId: "call-1",
                costThb: 0.02,
                latencyMs: 1200,
            },
            {
                sampleId: "BR-002",
                provider: "openai",
                model: "gpt-6.1-terra",
                candidateId: "openai-terra",
                callId: "call-2",
                costThb: 0.03,
                latencyMs: 1400,
            },
        ],
        reviewEntries: [
            { sampleId: "BR-001", itemId: "ADV-006", runtimeRole: "advisor", humanLabel: "pass" },
            { sampleId: "BR-002", itemId: "ADV-006", runtimeRole: "advisor", humanLabel: "fail" },
        ],
    });

    assert.deepEqual(rows.map((row) => row.humanLabel), ["pass", "fail"]);
    assert.equal(rows[0].model, "gpt-6.1-terra");
    assert.equal(rows[0].runtimeRole, "advisor");
});

test("marks mapped data as partial human review instead of a completed quality gate", () => {
    const [aggregate] = aggregateRoleQualityMapping([
        {
            sampleId: "BR-001",
            itemId: "ADV-006",
            provider: "ollama",
            model: "qwen3.5:9b",
            candidateId: "ollama-qwen9b",
            runtimeRole: "advisor",
            humanLabel: "fail",
            costThb: 0,
            latencyMs: 900,
        },
    ]);

    assert.equal(aggregate.reviewedSamples, 1);
    assert.equal(aggregate.humanPassRate, 0);
    assert.equal(aggregate.evidenceStatus, "partial_human_review");
    assert.match(aggregate.limitations[0], /blind human-review/);
});

test("marks quality mapping insufficient when cost coverage is incomplete", () => {
    const [aggregate] = aggregateRoleQualityMapping([
        {
            sampleId: "BR-001",
            itemId: "SALE-E-004",
            provider: "openai",
            model: "gpt-6.1-terra",
            candidateId: "openai-terra",
            runtimeRole: "sales",
            humanLabel: "pass",
            costThb: null,
            latencyMs: 900,
        },
    ]);

    assert.equal(aggregate.evidenceStatus, "insufficient");
    assert.equal(aggregate.costCoverageRate, 0);
    assert.match(aggregate.limitations.at(-1), /cost หรือ latency/);
});

test("rejects duplicate human-review sample IDs", () => {
    assert.throws(
        () => mapBlindHumanReview({
            keyEntries: [],
            reviewEntries: [
                { sampleId: "BR-001", itemId: "ADV-006", runtimeRole: "advisor", humanLabel: "pass" },
                { sampleId: "BR-001", itemId: "ADV-006", runtimeRole: "advisor", humanLabel: "fail" },
            ],
        }),
        /duplicate human review sample/,
    );
});
