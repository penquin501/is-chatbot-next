import assert from "node:assert/strict";
import test from "node:test";

import { HumanMessage } from "@langchain/core/messages";

import { enterModelRunContext } from "./model-run-context.ts";
import {
    extractModelUsage,
    instrumentRecommendationChatModel,
    ModelRunBudgetExceededError,
} from "./model-run-metrics.ts";

const config = {
    role: "intent",
    provider: "openai",
    model: "gpt-4o-mini",
};

function context() {
    enterModelRunContext({
        sessionId: "d1177068-6c8f-4772-8964-3ad291486a25",
        experimentId: "wp4-test",
    });
}

test("extracts LangChain usage without reading prompt or answer text", () => {
    assert.deepEqual(
        extractModelUsage({
            content: "not persisted",
            usage_metadata: {
                input_tokens: 100,
                output_tokens: 20,
                total_tokens: 120,
            },
        }),
        { inputTokens: 100, outputTokens: 20, totalTokens: 120 }
    );
});

test("records successful metadata and versioned estimated cost", async () => {
    context();
    const calls = [];
    const database = {
        async query(text, values) {
            calls.push({ text, values });
            return { rows: [] };
        },
    };
    const baseModel = {
        async invoke() {
            return {
                content: "in_scope",
                usage_metadata: {
                    input_tokens: 100,
                    output_tokens: 20,
                    total_tokens: 120,
                },
            };
        },
        async stream() {
            throw new Error("unused");
        },
    };
    const model = instrumentRecommendationChatModel({
        model: baseModel,
        config,
        dependencies: {
            env: {
                MODEL_RUN_METRICS_ENABLED: "true",
                MODEL_RUN_USD_TO_THB: "35",
                MODEL_RUN_EXCHANGE_RATE_VERSION: "test-rate",
            },
            database,
            nowMs: (() => {
                const values = [1000, 1250];
                return () => values.shift();
            })(),
            nowIso: () => "2026-07-29T00:00:00.000Z",
            createRunId: () => "11111111-1111-4111-8111-111111111111",
        },
    });

    await model.invoke([new HumanMessage("not persisted")]);

    assert.equal(calls.length, 2);
    assert.match(calls[0].text, /ON CONFLICT \(run_id\) DO NOTHING/);
    assert.match(calls[0].text, /INSERT INTO model_run_metrics/);
    assert.match(calls[1].text, /INSERT INTO public\.business_cost_records/);
    assert.equal(calls[0].values[7], 250);
    assert.equal(calls[0].values[10], 100);
    assert.equal(calls[0].values[11], 20);
    assert.equal(calls[0].values[12], 120);
    assert.equal(calls[0].values[13], 0.000027);
    assert.equal(calls[0].values[14], 0.000945);
    assert.equal(
        calls[0].values.includes("not persisted"),
        false
    );
});

test("uses versioned experimental provider pricing without storing content", async () => {
    context();
    const recorded = [];
    const model = instrumentRecommendationChatModel({
        model: {
            async invoke() {
                return {
                    content: "not persisted",
                    usage_metadata: {
                        input_tokens: 1000,
                        output_tokens: 100,
                        total_tokens: 1100,
                    },
                };
            },
            async stream() {
                throw new Error("unused");
            },
        },
        config: {
            role: "sales",
            provider: "anthropic",
            model: "claude-sonnet-5",
        },
        dependencies: {
            env: {
                MODEL_RUN_METRICS_ENABLED: "true",
                MODEL_RUN_USD_TO_THB: "35",
                MODEL_RUN_EXCHANGE_RATE_VERSION: "test-rate",
            },
            database: {
                async query(_text, values) {
                    recorded.push(values);
                    return { rows: [] };
                },
            },
        },
    });

    await model.invoke([]);

    assert.equal(recorded[0][13], 0.003);
    assert.equal(recorded[0][14], 0.105);
    assert.equal(
        recorded[0][15],
        "anthropic-claude-sonnet-5-intro-2026-07-29"
    );
    assert.equal(recorded[0].includes("not persisted"), false);
});

test("uses locked candidate pricing for newly registered Google models", async () => {
    context();
    const recorded = [];
    const model = instrumentRecommendationChatModel({
        model: {
            async invoke() {
                return {
                    content: "not persisted",
                    usage_metadata: {
                        input_tokens: 1000,
                        output_tokens: 100,
                        total_tokens: 1100,
                    },
                };
            },
            async stream() {
                throw new Error("unused");
            },
        },
        config: {
            role: "sales",
            provider: "google",
            model: "gemini-3.7-flash",
        },
        dependencies: {
            env: {
                MODEL_RUN_METRICS_ENABLED: "true",
                MODEL_RUN_USD_TO_THB: "35",
                MODEL_RUN_EXCHANGE_RATE_VERSION: "test-rate",
            },
            database: {
                async query(_text, values) {
                    recorded.push(values);
                    return { rows: [] };
                },
            },
        },
    });

    await model.invoke([]);

    assert.ok(Math.abs(recorded[0][13] - 0.0024) < 1e-12);
    assert.ok(Math.abs(recorded[0][14] - 0.084) < 1e-12);
    assert.equal(recorded[0][15], "google-2026-08-08");
    assert.equal(recorded[0].includes("not persisted"), false);
});

test("metrics write failure never fails a successful model call", async () => {
    context();
    const model = instrumentRecommendationChatModel({
        model: {
            async invoke() {
                return { content: "ok" };
            },
            async stream() {
                throw new Error("unused");
            },
        },
        config,
        dependencies: {
            env: { MODEL_RUN_METRICS_ENABLED: "true" },
            database: {
                async query() {
                    throw new Error("table unavailable");
                },
            },
        },
    });

    assert.equal((await model.invoke([])).content, "ok");
});

test("budget-metrics outage never blocks a paid model call", async () => {
    context();
    let invoked = false;
    const model = instrumentRecommendationChatModel({
        model: {
            async invoke() {
                invoked = true;
                return { content: "ok" };
            },
            async stream() {
                throw new Error("unused");
            },
        },
        config,
        dependencies: {
            env: {
                MODEL_RUN_METRICS_ENABLED: "true",
                MODEL_RUN_HARD_LIMIT_THB: "3000",
                MODEL_RUN_USD_TO_THB: "35",
            },
            database: {
                async query() {
                    throw new Error("metrics database unavailable");
                },
            },
        },
    });

    assert.equal((await model.invoke([])).content, "ok");
    assert.equal(invoked, true);
});

test("hard limit blocks an experimental paid call before invocation", async () => {
    context();
    let invoked = false;
    const inserts = [];
    const model = instrumentRecommendationChatModel({
        model: {
            async invoke() {
                invoked = true;
                return { content: "should not run" };
            },
            async stream() {
                throw new Error("unused");
            },
        },
        config,
        dependencies: {
            env: {
                MODEL_RUN_METRICS_ENABLED: "true",
                MODEL_RUN_HARD_LIMIT_THB: "3000",
                MODEL_RUN_USD_TO_THB: "35",
            },
            database: {
                async query(text, values) {
                    if (text.includes("SUM(estimated_cost_thb)")) {
                        return { rows: [{ spent_thb: "3000" }] };
                    }
                    inserts.push(values);
                    return { rows: [] };
                },
            },
        },
    });

    await assert.rejects(
        () => model.invoke([]),
        ModelRunBudgetExceededError
    );
    assert.equal(invoked, false);
    assert.equal(inserts[0][8], "blocked");
    assert.equal(inserts[0][17], "experiment_budget_exceeded");
});

test("stream metric is written only after the stream is consumed", async () => {
    context();
    const calls = [];
    const model = instrumentRecommendationChatModel({
        model: {
            async invoke() {
                throw new Error("unused");
            },
            async stream() {
                return (async function* () {
                    yield { content: "a" };
                    yield {
                        content: "b",
                        usage_metadata: {
                            input_tokens: 2,
                            output_tokens: 2,
                            total_tokens: 4,
                        },
                    };
                })();
            },
        },
        config,
        dependencies: {
            env: { MODEL_RUN_METRICS_ENABLED: "true" },
            database: {
                async query(text, values) {
                    calls.push({ text, values });
                    return { rows: [] };
                },
            },
        },
    });

    const stream = await model.stream([]);
    assert.equal(calls.length, 0);
    let output = "";
    for await (const chunk of stream) output += chunk.content;
    assert.equal(output, "ab");
    assert.equal(calls.length, 2);
    assert.match(calls[0].text, /INSERT INTO model_run_metrics/);
    assert.match(calls[1].text, /INSERT INTO public\.business_cost_records/);
    assert.equal(calls[0].values[12], 4);
});
