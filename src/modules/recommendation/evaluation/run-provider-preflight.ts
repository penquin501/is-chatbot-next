import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Pool } from "pg";

import {
    createRecommendationChatModel,
    type RecommendationModelProvider,
} from "../chat-model-factory.ts";
import { enterModelRunContext } from "../model-run-context.ts";

const EXPERIMENT_ID = "wp5-provider-preflight-v1";

const CONDITIONS: Array<{
    id: string;
    provider: RecommendationModelProvider;
    model: string;
}> = [
    {
        id: "openai-luna",
        provider: "openai",
        model: "gpt-5.6-luna",
    },
    {
        id: "anthropic-sonnet",
        provider: "anthropic",
        model: "claude-sonnet-5",
    },
    {
        id: "openrouter-qwen",
        provider: "openrouter",
        model: "qwen/qwen3-235b-a22b-2507",
    },
];

function requireEnvironment(names: string[]) {
    const missing = names.filter((name) => !process.env[name]?.trim());
    if (missing.length > 0) {
        throw new Error(`Missing required environment: ${missing.join(", ")}`);
    }
}

function safeFailure(error: unknown) {
    const record =
        error && typeof error === "object"
            ? (error as Record<string, unknown>)
            : {};
    return {
        code:
            typeof record.code === "string"
                ? record.code
                : "provider_request_failed",
        status:
            typeof record.status === "number" ? record.status : null,
    };
}

async function main() {
    requireEnvironment([
        "PG_HOST",
        "PG_PORT",
        "PG_USER",
        "PG_PASSWORD",
        "PG_DATABASE",
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "OPENROUTER_API_KEY",
        "MODEL_RUN_USD_TO_THB",
        "MODEL_RUN_EXCHANGE_RATE_VERSION",
    ]);

    process.env.MODEL_RUN_METRICS_ENABLED = "true";
    process.env.MODEL_RUN_EXPERIMENT_ID = EXPERIMENT_ID;

    const pool = new Pool({
        host: process.env.PG_HOST,
        port: Number(process.env.PG_PORT),
        user: process.env.PG_USER,
        password: process.env.PG_PASSWORD,
        database: process.env.PG_DATABASE,
        ssl:
            process.env.PG_SSL === "true"
                ? { rejectUnauthorized: false }
                : false,
        max: 2,
        connectionTimeoutMillis: 5000,
    });
    let sessionId: string | null = null;
    const outcomes: Array<{
        id: string;
        provider: RecommendationModelProvider;
        model: string;
        responsePresent: boolean;
        failure: ReturnType<typeof safeFailure> | null;
    }> = [];

    try {
        const session = await pool.query<{ id: string }>(
            `
            INSERT INTO chat_sessions (title, user_id)
            VALUES ($1, NULL)
            RETURNING id
            `,
            ["WP5 provider preflight"]
        );
        sessionId = session.rows[0].id;
        enterModelRunContext({
            sessionId,
            experimentId: EXPERIMENT_ID,
        });

        for (const condition of CONDITIONS) {
            process.env.RECOMMENDATION_SALES_PROVIDER = condition.provider;
            process.env.RECOMMENDATION_SALES_MODEL = condition.model;
            try {
                const model = createRecommendationChatModel("sales", {
                    maxTokens: 64,
                });
                const response = await model.invoke([
                    new SystemMessage(
                        "This is a provider connectivity preflight. Return a short plain-text acknowledgement."
                    ),
                    new HumanMessage("ตอบสั้น ๆ ว่าพร้อมใช้งาน"),
                ]);
                outcomes.push({
                    ...condition,
                    responsePresent:
                        typeof response.content === "string" &&
                        response.content.trim().length > 0,
                    failure: null,
                });
            } catch (error) {
                outcomes.push({
                    ...condition,
                    responsePresent: false,
                    failure: safeFailure(error),
                });
            }
        }

        const metrics = await pool.query<{
            provider: string;
            model: string;
            latency_ms: number;
            status: string;
            input_tokens: string | null;
            output_tokens: string | null;
            total_tokens: string | null;
            estimated_cost_usd: string | null;
            estimated_cost_thb: string | null;
            pricing_version: string | null;
            exchange_rate_version: string | null;
            error_code: string | null;
        }>(
            `
            SELECT
                provider, model, latency_ms, status,
                input_tokens::text, output_tokens::text, total_tokens::text,
                estimated_cost_usd::text, estimated_cost_thb::text,
                pricing_version, exchange_rate_version, error_code
            FROM model_run_metrics
            WHERE experiment_id = $1
              AND session_id = $2::uuid
            ORDER BY created_at, provider
            `,
            [EXPERIMENT_ID, sessionId]
        );
        const report = {
            schemaVersion: "wp5-provider-preflight-v1",
            experimentId: EXPERIMENT_ID,
            generatedAt: new Date().toISOString(),
            storesPromptOrResponse: false,
            conditions: outcomes,
            metrics: metrics.rows,
            passed:
                outcomes.length === CONDITIONS.length &&
                outcomes.every(
                    (outcome) =>
                        outcome.responsePresent && outcome.failure === null
                ) &&
                metrics.rows.length === CONDITIONS.length &&
                metrics.rows.every(
                    (metric) =>
                        metric.status === "success" &&
                        metric.input_tokens !== null &&
                        metric.output_tokens !== null &&
                        metric.estimated_cost_usd !== null &&
                        metric.estimated_cost_thb !== null
                ),
        };
        const outputDirectory = path.join(
            process.cwd(),
            "artifacts",
            "provider-preflight",
            EXPERIMENT_ID
        );
        await mkdir(outputDirectory, { recursive: true });
        const outputPath = path.join(outputDirectory, "report.json");
        await writeFile(
            outputPath,
            `${JSON.stringify(report, null, 2)}\n`,
            "utf8"
        );
        console.log(
            JSON.stringify({
                experimentId: EXPERIMENT_ID,
                passed: report.passed,
                providers: report.metrics.map((metric) => ({
                    provider: metric.provider,
                    status: metric.status,
                    inputTokens: metric.input_tokens,
                    outputTokens: metric.output_tokens,
                    latencyMs: metric.latency_ms,
                    estimatedCostThb: metric.estimated_cost_thb,
                    errorCode: metric.error_code,
                })),
                outputPath,
            })
        );
        if (!report.passed) process.exitCode = 1;
    } finally {
        if (sessionId) {
            await pool.query(
                "DELETE FROM chat_sessions WHERE id = $1::uuid",
                [sessionId]
            );
        }
        await pool.end();
    }
}

main().catch((error) => {
    console.error(JSON.stringify(safeFailure(error)));
    process.exitCode = 1;
});
