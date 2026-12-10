import assert from "node:assert/strict";
import test from "node:test";

import {
    collectBusinessEvidence,
    collectModelEvidence,
} from "./research-evidence-collector.ts";

function period() {
    return {
        from: new Date("2026-12-01T00:00:00.000Z"),
        to: new Date("2026-12-08T00:00:00.000Z"),
    };
}

test("RC-10 collector stays insufficient without interest and attempt events", async () => {
    const writes = [];
    const database = {
        async query(text, values) {
            if (text.includes("business_dashboard_events")) {
                return {
                    rows: [{
                        count: "10",
                        priced: "10",
                        eligible_cycles: "2",
                        interested: "0",
                        attempted: "0",
                        complete_sequences: "0",
                    }],
                };
            }
            writes.push({ text, values });
            return { rows: [] };
        },
    };

    await collectBusinessEvidence(database, period());

    assert.equal(writes.length, 1);
    assert.equal(writes[0].values[0], "RC-10");
    assert.equal(writes[0].values[8], "insufficient");
    assert.match(writes[0].values[5], /eligibleCycles/);
});

test("RC-10 does not support events from different vehicles or cycles", async () => {
    const writes = [];
    const database = {
        async query(text, values) {
            if (text.includes("business_dashboard_events")) return { rows: [{
                count: "10", priced: "10", eligible_cycles: "2", interested: "1",
                attempted: "1", complete_sequences: "0",
            }] };
            writes.push({ text, values });
            return { rows: [] };
        },
    };
    await collectBusinessEvidence(database, period());
    assert.equal(writes[0].values[8], "insufficient");
    assert.match(writes[0].values[5], /completeSequences/);
});

test("RC-11 collector distinguishes successful cost coverage from failures and quality evidence", async () => {
    const writes = [];
    const database = {
        async query(text, values) {
            if (text.includes("GROUP BY provider, model, role")) {
                return {
                    rows: [{
                        provider: "openai",
                        model: "gpt-5.6-luna",
                        role: "sales",
                        runs: "3",
                        successful_runs: "2",
                        successful_cost_runs: "2",
                        missing_success_cost_runs: "0",
                        avg_latency: "120",
                        cost: "0.20",
                    }],
                };
            }
            if (text.includes("baseline_runs")) {
                return { rows: [{ baseline_runs: "2", quality_score_records: "1" }] };
            }
            writes.push({ text, values });
            return { rows: [] };
        },
    };

    await collectModelEvidence(database, period());

    assert.equal(writes.length, 1);
    assert.equal(writes[0].values[0], "RC-11");
    assert.equal(writes[0].values[8], "supported");
    const value = JSON.parse(writes[0].values[5]);
    assert.deepEqual(value, {
        provider: "openai",
        model: "gpt-5.6-luna",
        role: "sales",
        runs: 3,
        successfulRuns: 2,
        successfulCostRuns: 2,
        missingSuccessfulCostRuns: 0,
        averageLatencyMs: 120,
        costThb: 0.2,
        baselineRuns: 2,
        qualityScoreRecords: 1,
    });
});
