import assert from "node:assert/strict";
import test from "node:test";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";

import {
    createRecommendationChatModel,
    resolveRecommendationModelConfig,
} from "./chat-model-factory.ts";

test("defaults every role to the existing OpenAI model", () => {
    for (const role of ["intent", "profile", "sales", "advisor"]) {
        assert.deepEqual(resolveRecommendationModelConfig(role, {}), {
            role,
            provider: "openai",
            model: "gpt-4o-mini",
        });
    }
});

test("resolves role-specific local models without changing other roles", () => {
    const env = {
        RECOMMENDATION_INTENT_PROVIDER: "ollama",
        RECOMMENDATION_INTENT_MODEL: "qwen2.5:7b-instruct",
        RECOMMENDATION_ADVISOR_PROVIDER: "ollama",
        RECOMMENDATION_ADVISOR_MODEL: "qwen3:8b",
        OLLAMA_BASE_URL: "http://127.0.0.1:11434/",
    };

    assert.deepEqual(resolveRecommendationModelConfig("intent", env), {
        role: "intent",
        provider: "ollama",
        model: "qwen2.5:7b-instruct",
        baseUrl: "http://127.0.0.1:11434",
    });
    assert.deepEqual(resolveRecommendationModelConfig("advisor", env), {
        role: "advisor",
        provider: "ollama",
        model: "qwen3:8b",
        baseUrl: "http://127.0.0.1:11434",
    });
    assert.equal(
        resolveRecommendationModelConfig("sales", env).provider,
        "openai"
    );
});

test("resolves approved Anthropic and OpenRouter provider configuration", () => {
    assert.deepEqual(
        resolveRecommendationModelConfig("sales", {
            RECOMMENDATION_SALES_PROVIDER: "anthropic",
            RECOMMENDATION_SALES_MODEL: "claude-sonnet-5",
        }),
        {
            role: "sales",
            provider: "anthropic",
            model: "claude-sonnet-5",
            baseUrl: "https://api.anthropic.com",
        }
    );
    assert.deepEqual(
        resolveRecommendationModelConfig("advisor", {
            RECOMMENDATION_ADVISOR_PROVIDER: "openrouter",
            RECOMMENDATION_ADVISOR_MODEL:
                "qwen/qwen3-235b-a22b-2507",
        }),
        {
            role: "advisor",
            provider: "openrouter",
            model: "qwen/qwen3-235b-a22b-2507",
            baseUrl: "https://openrouter.ai/api/v1",
        }
    );
    assert.deepEqual(
        resolveRecommendationModelConfig("sales", {
            RECOMMENDATION_SALES_PROVIDER: "google",
            RECOMMENDATION_SALES_MODEL: "gemini-3.7-flash",
        }),
        {
            role: "sales",
            provider: "google",
            model: "gemini-3.7-flash",
            baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        }
    );
});

test("routes model creation through the selected provider adapter", () => {
    const calls = [];
    const marker = {
        async invoke() {
            return { content: "ok" };
        },
        async stream() {
            return (async function* () {
                yield { content: "ok" };
            })();
        },
    };

    const actual = createRecommendationChatModel(
        "advisor",
        { temperature: 0.2, maxTokens: 100, timeoutMs: 150_000 },
        {
            env: {
                RECOMMENDATION_ADVISOR_PROVIDER: "ollama",
                RECOMMENDATION_ADVISOR_MODEL: "qwen3:8b",
            },
            createOllama(config, options) {
                calls.push({ config, options });
                return marker;
            },
        }
    );

    assert.equal(actual, marker);
    assert.equal(calls[0].config.model, "qwen3:8b");
    assert.equal(calls[0].options.maxTokens, 100);
    assert.equal(calls[0].options.timeoutMs, 150_000);
});

test("omits unsupported temperature for OpenAI GPT-5.6 models", () => {
    let captured;
    const marker = {
        async invoke() {
            return { content: "ok" };
        },
        async stream() {
            return (async function* () {
                yield { content: "ok" };
            })();
        },
    };

    createRecommendationChatModel(
        "intent",
        { temperature: 0, maxTokens: 8 },
        {
            env: {
                RECOMMENDATION_INTENT_PROVIDER: "openai",
                RECOMMENDATION_INTENT_MODEL: "gpt-5.6-luna",
            },
            createOpenAI(config, options) {
                captured = { config, options };
                return marker;
            },
        }
    );

    assert.equal(captured.config.model, "gpt-5.6-luna");
    assert.equal("temperature" in captured.options, false);
    assert.equal(captured.options.maxTokens, 8);
});

test("uses max completion tokens for OpenAI GPT-6 models", () => {
    let captured;
    const marker = {
        async invoke() {
            return { content: "ok" };
        },
        async stream() {
            return (async function* () {
                yield { content: "ok" };
            })();
        },
    };

    createRecommendationChatModel(
        "sales",
        { temperature: 0, maxTokens: 16 },
        {
            env: {
                RECOMMENDATION_SALES_PROVIDER: "openai",
                RECOMMENDATION_SALES_MODEL: "gpt-6-astra",
            },
            createOpenAI(_config, options) {
                captured = options;
                return marker;
            },
        }
    );

    assert.equal(captured.modelKwargs.max_completion_tokens, 16);
    assert.equal("maxTokens" in captured, false);
    assert.equal("temperature" in captured, false);
});

test("preserves requested temperature for compatible OpenAI models", () => {
    let captured;
    const marker = {
        async invoke() {
            return { content: "ok" };
        },
        async stream() {
            return (async function* () {
                yield { content: "ok" };
            })();
        },
    };

    createRecommendationChatModel(
        "intent",
        { temperature: 0, maxTokens: 8 },
        {
            env: {
                RECOMMENDATION_INTENT_PROVIDER: "openai",
                RECOMMENDATION_INTENT_MODEL: "gpt-4o-mini",
            },
            createOpenAI(config, options) {
                captured = { config, options };
                return marker;
            },
        }
    );

    assert.equal(captured.config.model, "gpt-4o-mini");
    assert.equal(captured.options.temperature, 0);
    assert.equal(captured.options.maxTokens, 8);
});

test("rejects unsupported providers and missing Ollama model names", () => {
    assert.throws(
        () =>
            resolveRecommendationModelConfig("intent", {
                RECOMMENDATION_INTENT_PROVIDER: "unknown",
            }),
        /Unsupported/
    );
    assert.throws(
        () =>
            resolveRecommendationModelConfig("intent", {
                RECOMMENDATION_INTENT_PROVIDER: "ollama",
            }),
        /MODEL is required/
    );
});

test("Ollama adapter preserves roles and generation options", async () => {
    const originalFetch = globalThis.fetch;
    let captured;
    globalThis.fetch = async (url, init) => {
        captured = {
            url,
            body: JSON.parse(init.body),
            signal: init.signal,
        };
        return new Response(
            JSON.stringify({ message: { content: "in_scope" } }),
            { status: 200 }
        );
    };

    try {
        const model = createRecommendationChatModel(
            "intent",
            { temperature: 0, maxTokens: 8 },
            {
                env: {
                    RECOMMENDATION_INTENT_PROVIDER: "ollama",
                    RECOMMENDATION_INTENT_MODEL: "qwen2.5:7b-instruct",
                    OLLAMA_BASE_URL: "http://127.0.0.1:11434/",
                },
            }
        );
        const response = await model.invoke([
            new SystemMessage("classify"),
            new HumanMessage("หารถ"),
        ]);

        assert.equal(response.content, "in_scope");
        assert.equal(captured.url, "http://127.0.0.1:11434/api/chat");
        assert.deepEqual(captured.body.messages, [
            { role: "system", content: "classify" },
            { role: "user", content: "หารถ" },
        ]);
        // num_ctx ต้องถูกส่งไปทุกครั้ง — ถ้าไม่ส่ง Ollama จะเปิดช่องรับข้อมูลตามค่าตั้งต้น
        // (เล็กกว่าความสามารถของโมเดลมาก) แล้วตัด prompt ส่วนเกินทิ้งเงียบๆ
        assert.deepEqual(captured.body.options, {
            temperature: 0,
            num_predict: 8,
            num_ctx: 4096,
        });
        assert.ok(captured.signal instanceof AbortSignal);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("Anthropic adapter separates system messages and omits sampling parameters", async () => {
    const originalFetch = globalThis.fetch;
    let captured;
    globalThis.fetch = async (url, init) => {
        captured = {
            url,
            headers: init.headers,
            body: JSON.parse(init.body),
        };
        return new Response(
            JSON.stringify({
                content: [{ type: "text", text: "พร้อมช่วยเลือกค่ะ" }],
                usage: { input_tokens: 12, output_tokens: 5 },
            }),
            { status: 200 }
        );
    };

    try {
        const model = createRecommendationChatModel(
            "sales",
            { temperature: 0, maxTokens: 1200 },
            {
                env: {
                    RECOMMENDATION_SALES_PROVIDER: "anthropic",
                    RECOMMENDATION_SALES_MODEL: "claude-sonnet-5",
                    ANTHROPIC_API_KEY: "test-key",
                },
            }
        );
        const response = await model.invoke([
            new SystemMessage("เป็นผู้ช่วยขายรถ"),
            new HumanMessage("ช่วยแนะนำรถ"),
        ]);

        assert.equal(response.content, "พร้อมช่วยเลือกค่ะ");
        assert.equal(captured.url, "https://api.anthropic.com/v1/messages");
        assert.equal(captured.body.system, "เป็นผู้ช่วยขายรถ");
        assert.deepEqual(captured.body.messages, [
            { role: "user", content: "ช่วยแนะนำรถ" },
        ]);
        assert.equal(captured.body.max_tokens, 1200);
        assert.equal("temperature" in captured.body, false);
        assert.equal(captured.headers["x-api-key"], "test-key");
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("OpenRouter adapter uses the approved model and no temperature override", async () => {
    const originalFetch = globalThis.fetch;
    let captured;
    globalThis.fetch = async (url, init) => {
        captured = {
            url,
            headers: init.headers,
            body: JSON.parse(init.body),
        };
        return new Response(
            JSON.stringify({
                choices: [{ message: { content: "advisor result" } }],
                usage: { prompt_tokens: 20, completion_tokens: 8 },
            }),
            { status: 200 }
        );
    };

    try {
        const model = createRecommendationChatModel(
            "advisor",
            { maxTokens: 1200 },
            {
                env: {
                    RECOMMENDATION_ADVISOR_PROVIDER: "openrouter",
                    RECOMMENDATION_ADVISOR_MODEL:
                        "qwen/qwen3-235b-a22b-2507",
                    OPENROUTER_API_KEY: "test-key",
                },
            }
        );
        const response = await model.invoke([
            new SystemMessage("analyze"),
            new HumanMessage("compare"),
        ]);

        assert.equal(response.content, "advisor result");
        assert.equal(
            captured.url,
            "https://openrouter.ai/api/v1/chat/completions"
        );
        assert.equal(
            captured.body.model,
            "qwen/qwen3-235b-a22b-2507"
        );
        assert.equal(captured.body.max_tokens, 1200);
        assert.equal("temperature" in captured.body, false);
        assert.equal(captured.headers.Authorization, "Bearer test-key");
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("Google adapter maps messages, API key and usage metadata", async () => {
    const originalFetch = globalThis.fetch;
    let captured;
    globalThis.fetch = async (url, init) => {
        captured = {
            url,
            headers: init.headers,
            body: JSON.parse(init.body),
        };
        return new Response(
            JSON.stringify({
                candidates: [
                    { content: { parts: [{ text: "พร้อมช่วยเลือกค่ะ" }] } },
                ],
                usageMetadata: {
                    promptTokenCount: 14,
                    candidatesTokenCount: 6,
                    totalTokenCount: 20,
                },
            }),
            { status: 200 }
        );
    };

    try {
        const model = createRecommendationChatModel(
            "sales",
            { maxTokens: 1200 },
            {
                env: {
                    RECOMMENDATION_SALES_PROVIDER: "google",
                    RECOMMENDATION_SALES_MODEL: "gemini-3.7-flash",
                    GOOGLE_API_KEY: "test-key",
                },
            }
        );
        const response = await model.invoke([
            new SystemMessage("เป็นผู้ช่วยขายรถ"),
            new HumanMessage("ช่วยแนะนำรถ"),
        ]);

        assert.equal(response.content, "พร้อมช่วยเลือกค่ะ");
        assert.equal(
            captured.url,
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:generateContent"
        );
        assert.equal(captured.headers["x-goog-api-key"], "test-key");
        assert.deepEqual(captured.body.systemInstruction, {
            parts: [{ text: "เป็นผู้ช่วยขายรถ" }],
        });
        assert.deepEqual(captured.body.contents, [
            { role: "user", parts: [{ text: "ช่วยแนะนำรถ" }] },
        ]);
        assert.deepEqual(captured.body.generationConfig, {
            maxOutputTokens: 1200,
        });
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("paid adapters fail closed when their API key is unavailable", () => {
    assert.throws(
        () =>
            createRecommendationChatModel("sales", {}, {
                env: {
                    RECOMMENDATION_SALES_PROVIDER: "anthropic",
                    RECOMMENDATION_SALES_MODEL: "claude-sonnet-5",
                },
            }),
        /ANTHROPIC_API_KEY is required/
    );
    assert.throws(
        () =>
            createRecommendationChatModel("advisor", {}, {
                env: {
                    RECOMMENDATION_ADVISOR_PROVIDER: "openrouter",
                    RECOMMENDATION_ADVISOR_MODEL:
                        "qwen/qwen3-235b-a22b-2507",
                },
            }),
        /OPENROUTER_API_KEY is required/
    );
    assert.throws(
        () =>
            createRecommendationChatModel("sales", {}, {
                env: {
                    RECOMMENDATION_SALES_PROVIDER: "google",
                    RECOMMENDATION_SALES_MODEL: "gemini-3.7-flash",
                },
            }),
        /GOOGLE_API_KEY or GEMINI_API_KEY is required/
    );
});
