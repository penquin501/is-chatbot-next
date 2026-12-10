import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Pool } from "pg";

import { createRecommendationChatModel } from "../chat-model-factory.ts";
import { enterModelRunContext } from "../model-run-context.ts";

const EXPERIMENT_ID = "post-wp6-anthropic-opus-retry-2026-11-18";
const MODEL = "claude-opus-5";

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

async function main() {
  requireEnvironment([
    "PG_HOST",
    "PG_PORT",
    "PG_USER",
    "PG_PASSWORD",
    "PG_DATABASE",
    "ANTHROPIC_API_KEY",
    "MODEL_RUN_USD_TO_THB",
    "MODEL_RUN_EXCHANGE_RATE_VERSION",
  ]);

  process.env.MODEL_RUN_METRICS_ENABLED = "true";
  process.env.MODEL_RUN_EXPERIMENT_ID = EXPERIMENT_ID;
  process.env.RECOMMENDATION_SALES_PROVIDER = "anthropic";
  process.env.RECOMMENDATION_SALES_MODEL = MODEL;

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
  let responsePresent = false;
  let failure: ReturnType<typeof safeFailure> | null = null;

  try {
    const session = await pool.query<{ id: string }>(
      `INSERT INTO chat_sessions (title, user_id) VALUES ($1, NULL) RETURNING id`,
      ["Anthropic Opus retry smoke"]
    );
    sessionId = session.rows[0].id;
    enterModelRunContext({ sessionId, experimentId: EXPERIMENT_ID });

    try {
      const model = createRecommendationChatModel("sales", {
        maxTokens: 128,
        timeoutMs: 120_000,
      });
      const response = await model.invoke([
        new SystemMessage(
          "This is a metadata-only provider retry. Reply with one short sentence."
        ),
        new HumanMessage("ตอบสั้น ๆ ว่าพร้อมใช้งาน"),
      ]);
      responsePresent =
        typeof response.content === "string" &&
        response.content.trim().length > 0;
    } catch (error) {
      failure = safeFailure(error);
    }

    const metrics = await pool.query(
      `
      SELECT provider, model, status, latency_ms,
        input_tokens::text, output_tokens::text, total_tokens::text,
        estimated_cost_usd::text, estimated_cost_thb::text,
        pricing_version, exchange_rate_version, error_code
      FROM model_run_metrics
      WHERE experiment_id = $1 AND session_id = $2::uuid
      ORDER BY created_at
      `,
      [EXPERIMENT_ID, sessionId]
    );
    const report = {
      schemaVersion: "anthropic-opus-retry-smoke-v1",
      experimentId: EXPERIMENT_ID,
      generatedAt: new Date().toISOString(),
      runtime: "local-supabase",
      provider: "anthropic",
      model: MODEL,
      maxTokens: 128,
      storesPromptOrResponse: false,
      responsePresent,
      failure,
      metrics: metrics.rows,
      passed:
        responsePresent &&
        failure === null &&
        metrics.rows.length === 1 &&
        metrics.rows[0].status === "success",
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
        responsePresent,
        failureCode: failure?.code ?? null,
        failureStatus: failure?.status ?? null,
        metricCount: metrics.rows.length,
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
