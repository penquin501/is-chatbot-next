import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Pool } from "pg";

import { createRecommendationChatModel } from "../chat-model-factory.ts";
import { enterModelRunContext } from "../model-run-context.ts";

const EXPERIMENT_ID = "post-wp6-google-access-smoke-2026-11-18-v2";
const MAX_TOKENS = 128;
const CONDITIONS = [
  { id: "google-flash-36", model: "gemini-3.6-flash" },
  { id: "google-flash-37", model: "gemini-3.7-flash" },
  { id: "google-flash-38", model: "gemini-3.8-flash" },
] as const;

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
    "MODEL_RUN_USD_TO_THB",
    "MODEL_RUN_EXCHANGE_RATE_VERSION",
  ]);
  if (!process.env.GOOGLE_API_KEY?.trim() && !process.env.GEMINI_API_KEY?.trim()) {
    throw new Error("Missing required environment: GOOGLE_API_KEY or GEMINI_API_KEY");
  }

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
    model: string;
    responsePresent: boolean;
    failure: ReturnType<typeof safeFailure> | null;
  }> = [];

  try {
    const session = await pool.query<{ id: string }>(
      `INSERT INTO chat_sessions (title, user_id) VALUES ($1, NULL) RETURNING id`,
      ["Google access smoke"]
    );
    sessionId = session.rows[0].id;
    enterModelRunContext({ sessionId, experimentId: EXPERIMENT_ID });

    for (const condition of CONDITIONS) {
      process.env.RECOMMENDATION_SALES_PROVIDER = "google";
      process.env.RECOMMENDATION_SALES_MODEL = condition.model;
      try {
        const model = createRecommendationChatModel("sales", {
          maxTokens: MAX_TOKENS,
          timeoutMs: 120_000,
        });
        const response = await model.invoke([
          new SystemMessage(
            "This is a metadata-only provider access smoke test. Reply with one short sentence."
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

    const metrics = await pool.query(
      `
      SELECT provider, model, status, latency_ms,
        input_tokens::text, output_tokens::text, total_tokens::text,
        estimated_cost_usd::text, estimated_cost_thb::text,
        pricing_version, exchange_rate_version, error_code
      FROM model_run_metrics
      WHERE experiment_id = $1 AND session_id = $2::uuid
      ORDER BY created_at, model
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
      schemaVersion: "google-access-smoke-v2",
      experimentId: EXPERIMENT_ID,
      generatedAt: new Date().toISOString(),
      runtime: "local-supabase",
      provider: "google",
      maxTokens: MAX_TOKENS,
      storesPromptOrResponse: false,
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
