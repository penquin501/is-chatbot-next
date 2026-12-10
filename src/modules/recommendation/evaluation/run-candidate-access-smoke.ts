import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Pool } from "pg";

import {
  createRecommendationChatModel,
  type RecommendationModelProvider,
} from "../chat-model-factory.ts";
import { enterModelRunContext } from "../model-run-context.ts";

const EXPERIMENT_ID = "post-wp6-candidate-access-smoke-2026-11-18-v2";

const CONDITIONS: Array<{
  id: string;
  provider: RecommendationModelProvider;
  model: string;
}> = [
  { id: "openai-terra", provider: "openai", model: "gpt-6.1-terra" },
  { id: "openai-sol", provider: "openai", model: "gpt-6.1-sol" },
  { id: "openai-astra", provider: "openai", model: "gpt-6-astra" },
  {
    id: "anthropic-haiku",
    provider: "anthropic",
    model: "claude-haiku-4-5-20251001",
  },
  {
    id: "anthropic-sonnet",
    provider: "anthropic",
    model: "claude-sonnet-5",
  },
  { id: "anthropic-opus", provider: "anthropic", model: "claude-opus-5" },
  { id: "google-flash-36", provider: "google", model: "gemini-3.6-flash" },
  { id: "google-flash-37", provider: "google", model: "gemini-3.7-flash" },
  { id: "google-flash-38", provider: "google", model: "gemini-3.8-flash" },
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
    status: typeof record.status === "number" ? record.status : null,
    message: error instanceof Error ? error.message : "unknown error",
  };
}

function providerEnvironmentName(provider: RecommendationModelProvider) {
  return provider === "openai"
    ? "OPENAI_API_KEY"
    : provider === "anthropic"
      ? "ANTHROPIC_API_KEY"
      : provider === "google"
        ? "GOOGLE_API_KEY or GEMINI_API_KEY"
        : "OPENROUTER_API_KEY";
}

async function main() {
  requireEnvironment([
    "PG_HOST",
    "PG_PORT",
    "PG_USER",
    "PG_PASSWORD",
    "PG_DATABASE",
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
    ssl: process.env.PG_SSL === "true" ? { rejectUnauthorized: false } : false,
    max: 1,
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
      `INSERT INTO chat_sessions (title, user_id) VALUES ($1, NULL) RETURNING id`,
      ["Candidate access smoke"]
    );
    sessionId = session.rows[0].id;
    enterModelRunContext({ sessionId, experimentId: EXPERIMENT_ID });

    for (const condition of CONDITIONS) {
      process.env.RECOMMENDATION_SALES_PROVIDER = condition.provider;
      process.env.RECOMMENDATION_SALES_MODEL = condition.model;
      try {
        const model = createRecommendationChatModel("sales", {
          maxTokens: 64,
          timeoutMs: 120_000,
        });
        const response = await model.invoke([
          new SystemMessage(
            "This is a metadata-only provider access smoke test. Reply with OK."
          ),
          new HumanMessage("OK"),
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
      provider: RecommendationModelProvider;
      model: string;
      status: string;
      latency_ms: number;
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
      SELECT provider, model, status, latency_ms,
        input_tokens::text, output_tokens::text, total_tokens::text,
        estimated_cost_usd::text, estimated_cost_thb::text,
        pricing_version, exchange_rate_version, error_code
      FROM model_run_metrics
      WHERE experiment_id = $1 AND session_id = $2::uuid
      ORDER BY created_at, provider, model
      `,
      [EXPERIMENT_ID, sessionId]
    );
    const costRecords = await pool.query<{ count: string }>(
      `
      SELECT COUNT(*)::text AS count
      FROM business_cost_records
      WHERE model_run_id IN (
        SELECT run_id FROM model_run_metrics
        WHERE experiment_id = $1 AND session_id = $2::uuid
      )
      `,
      [EXPERIMENT_ID, sessionId]
    );

    const report = {
      schemaVersion: "wp5-candidate-access-smoke-v2",
      experimentId: EXPERIMENT_ID,
      generatedAt: new Date().toISOString(),
      runtime: "local-supabase",
      storesPromptOrResponse: false,
      candidateCount: CONDITIONS.length,
      requiredKeyNames: [...new Set(CONDITIONS.map((item) => providerEnvironmentName(item.provider)))],
      conditions: outcomes,
      metrics: metrics.rows,
      costRecordCount: Number(costRecords.rows[0]?.count ?? 0),
      passed:
        outcomes.length === CONDITIONS.length &&
        outcomes.every(
          (outcome) => outcome.responsePresent && outcome.failure === null
        ) &&
        metrics.rows.length === CONDITIONS.length &&
        metrics.rows.every((metric) => metric.status === "success") &&
        Number(costRecords.rows[0]?.count ?? 0) === CONDITIONS.length,
    };
    const outputDirectory = path.join(
      process.cwd(),
      "artifacts",
      "role-evaluation"
    );
    await mkdir(outputDirectory, { recursive: true });
    const outputPath = path.join(outputDirectory, `${EXPERIMENT_ID}.json`);
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(
      JSON.stringify({
        experimentId: EXPERIMENT_ID,
        passed: report.passed,
        outcomes: outcomes.map((outcome) => ({
          id: outcome.id,
          provider: outcome.provider,
          model: outcome.model,
          responsePresent: outcome.responsePresent,
          failureCode: outcome.failure?.code ?? null,
          failureStatus: outcome.failure?.status ?? null,
        })),
        metricCount: metrics.rows.length,
        costRecordCount: report.costRecordCount,
        outputPath,
      })
    );
    if (!report.passed) process.exitCode = 1;
  } finally {
    if (sessionId) {
      await pool.query("DELETE FROM chat_sessions WHERE id = $1::uuid", [
        sessionId,
      ]);
    }
    await pool.end();
  }
}

void main();
