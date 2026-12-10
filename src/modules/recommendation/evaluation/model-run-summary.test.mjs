import assert from "node:assert/strict";
import test from "node:test";

import {
    buildModelRunSummary,
    loadModelRunSummary,
} from "./model-run-summary.ts";

const row = {
    role: "intent",
    provider: "openai",
    model: "gpt-4o-mini",
    status: "success",
    run_count: "2",
    average_latency_ms: "125.50",
    p95_latency_ms: "149",
    input_tokens: "200",
    output_tokens: "40",
    estimated_cost_usd: "0.000054",
    estimated_cost_thb: "0.00189",
};

test("builds a versioned aggregate without conversation content", () => {
    const summary = buildModelRunSummary({
        experimentId: "demo-1",
        generatedAt: "2026-07-29T00:00:00.000Z",
        rows: [row],
    });

    assert.equal(summary.schemaVersion, "model-run-summary-v1");
    assert.equal(summary.totals.runs, 2);
    assert.equal(summary.totals.inputTokens, 200);
    assert.equal(summary.groups[0].p95LatencyMs, 149);
    assert.equal(JSON.stringify(summary).includes("prompt"), false);
    assert.equal(JSON.stringify(summary).includes("message"), false);
});

test("loads only the requested experiment", async () => {
    const calls = [];
    const summary = await loadModelRunSummary({
        database: {
            async query(text, values) {
                calls.push({ text, values });
                return { rows: [row] };
            },
        },
        experimentId: "demo-2",
        generatedAt: "2026-07-29T00:00:00.000Z",
    });

    assert.deepEqual(calls[0].values, ["demo-2"]);
    assert.match(calls[0].text, /WHERE experiment_id = \$1/);
    assert.equal(summary.experimentId, "demo-2");
});
