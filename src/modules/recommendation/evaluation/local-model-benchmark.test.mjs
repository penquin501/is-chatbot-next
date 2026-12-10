import assert from "node:assert/strict";
import test from "node:test";

import {
    LOCAL_MODEL_BENCHMARK_CASES,
    LOCAL_MODEL_BENCHMARK_VERSION,
} from "./local-model-benchmark-cases.ts";
import {
    summarizeBenchmarkDefinitions,
    validateBenchmarkDefinitions,
} from "./local-model-benchmark.ts";

test("local benchmark has a versioned, valid 20-case definition", () => {
    assert.equal(LOCAL_MODEL_BENCHMARK_VERSION, "wp4-local-baseline-2");
    assert.equal(LOCAL_MODEL_BENCHMARK_CASES.length, 20);
    assert.deepEqual(validateBenchmarkDefinitions(), []);
});

test("local benchmark covers five cases in each approved task group", () => {
    assert.deepEqual(summarizeBenchmarkDefinitions(), {
        total: 20,
        profile_extraction: 5,
        intent: 5,
        sales_reply: 5,
        advisor: 5,
    });
});

test("all local benchmark cases use synthetic inputs and unique IDs", () => {
    const ids = LOCAL_MODEL_BENCHMARK_CASES.map(
        (benchmarkCase) => benchmarkCase.id
    );
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(
        LOCAL_MODEL_BENCHMARK_CASES.some((benchmarkCase) =>
            /d1177068|cb877718|f0824949/i.test(
                JSON.stringify(benchmarkCase)
            )
        ),
        false
    );
});
