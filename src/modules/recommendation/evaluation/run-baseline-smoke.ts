import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Pool } from "pg";

import { createRecommendationChatModel } from "../chat-model-factory.ts";
import { enterModelRunContext } from "../model-run-context.ts";

const EXPERIMENT_ID = "post-wp6-baseline-smoke-2026-11-16";
const PROVIDER = "openai" as const;
const MODEL = "gpt-5.6-luna";

function requireEnvironment(names: string[]) {
  const missing = names.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Missing required environment: ${missing.join(", ")}`);
  }
}

function safeFailure(error: unknown) {
  const record = error && typeof error === "object" ? error as Record<string, unknown> : {};
  return {
    code: typeof record.code === "string" ? record.code : "baseline_smoke_failed",
    status: typeof record.status === "number" ? record.status : null,
    message: error instanceof Error ? error.message : "unknown error",
  };
}

async function main() {
  requireEnvironment([
    "PG_HOST", "PG_PORT", "PG_USER", "PG_PASSWORD", "PG_DATABASE",
    "OPENAI_API_KEY", "MODEL_RUN_USD_TO_THB", "MODEL_RUN_EXCHANGE_RATE_VERSION",
  ]);

  process.env.MODEL_RUN_METRICS_ENABLED = "true";
  process.env.MODEL_RUN_EXPERIMENT_ID = EXPERIMENT_ID;
  process.env.RECOMMENDATION_SALES_PROVIDER = PROVIDER;
  process.env.RECOMMENDATION_SALES_MODEL = MODEL;

  const localDatabase = ["127.0.0.1", "localhost", "::1"].includes(process.env.PG_HOST!);
  const pool = new Pool({
    host: process.env.PG_HOST,
    port: Number(process.env.PG_PORT),
    user: process.env.PG_USER,
    password: process.env.PG_PASSWORD,
    database: process.env.PG_DATABASE,
    ssl: localDatabase ? false : { rejectUnauthorized: false },
    max: 1,
    connectionTimeoutMillis: 5000,
  });

  let sessionId: string | null = null;
  try {
    const session = await pool.query<{ id: string }>(
      `INSERT INTO chat_sessions (title, user_id) VALUES ($1, NULL) RETURNING id`,
      ["Post-WP6 baseline smoke"]
    );
    sessionId = session.rows[0].id;
    enterModelRunContext({ sessionId, experimentId: EXPERIMENT_ID });

    const model = createRecommendationChatModel("sales", { maxTokens: 64 });
    const response = await model.invoke([
      new SystemMessage("This is a baseline connectivity smoke test. Return a short plain-text acknowledgement."),
      new HumanMessage("ตอบสั้น ๆ ว่าพร้อมใช้งาน"),
    ]);
    const responsePresent = typeof response.content === "string" && response.content.trim().length > 0;

    const metrics = await pool.query(
      `SELECT run_id, provider, model, latency_ms, status, input_tokens::text, output_tokens::text,
        total_tokens::text, estimated_cost_usd::text, estimated_cost_thb::text,
        pricing_version, exchange_rate_version, error_code
       FROM model_run_metrics
       WHERE experiment_id = $1 AND session_id = $2::uuid
       ORDER BY created_at`,
      [EXPERIMENT_ID, sessionId]
    );
    const costRecords = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM business_cost_records
       WHERE model_run_id = $1::uuid`,
      [metrics.rows[0]?.run_id ?? null]
    );
    const report = {
      schemaVersion: "post-wp6-baseline-smoke-v1",
      experimentId: EXPERIMENT_ID,
      generatedAt: new Date().toISOString(),
      runtime: "local-supabase",
      provider: PROVIDER,
      model: MODEL,
      storesPromptOrResponse: false,
      responsePresent,
      metrics: metrics.rows,
      costRecordCount: Number(costRecords.rows[0]?.count ?? 0),
      passed:
        responsePresent &&
        metrics.rows.length === 1 &&
        metrics.rows[0].status === "success" &&
        Number(costRecords.rows[0]?.count ?? 0) === 1,
    };
    const outputDirectory = path.join(process.cwd(), "artifacts", "baseline-smoke", EXPERIMENT_ID);
    await mkdir(outputDirectory, { recursive: true });
    const outputPath = path.join(outputDirectory, "report.json");
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(JSON.stringify({ ...report, outputPath }));
    if (!report.passed) process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify(safeFailure(error)));
    process.exitCode = 1;
  } finally {
    if (sessionId) await pool.query("DELETE FROM chat_sessions WHERE id = $1::uuid", [sessionId]);
    await pool.end();
  }
}

void main();
