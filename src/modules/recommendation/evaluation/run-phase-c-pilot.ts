import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";

import { closeDatabasePool } from "../../../lib/database.ts";
import { enterModelRunContext } from "../model-run-context.ts";
import {
  buildPhaseCPilotEvaluation,
  createPhaseCLiveModel,
  executePhaseCLiveCall,
  phaseCLiveOutputSchema,
} from "./phase-c-live.ts";
import { PHASE_C_FIXTURES } from "./phase-c-personalization-contract.ts";
import {
  PHASE_C_CHECKPOINT_VERSION,
  assertPhaseCExperimentIsolation,
  buildPhaseCSchedule,
  executePhaseCScheduledRun,
  phaseCCheckpointSchema,
  type PhaseCCheckpoint,
} from "./phase-c-runner.ts";

const isFullRun = process.env.WP5_PHASE_C_RUN_SCOPE === "full";
const RUN_CONFIG = isFullRun
  ? {
      experimentId: "wp5-c-personalization-full-v1",
      profileIds: new Set([
        "SP-H-01",
        "SP-H-03",
        "SP-H-04",
        "SP-R-01",
        "SP-R-03",
        "SP-R-04",
      ]),
      hardLimitThb: 100,
      plannedConversations: 18,
      manifestVersion: "wp5-phase-c-full-manifest-v1",
      summaryVersion: "wp5-phase-c-full-summary-v1",
    }
  : {
      experimentId: "wp5-c-personalization-pilot-v2",
      profileIds: new Set(["SP-H-02", "SP-R-02"]),
      hardLimitThb: 100,
      plannedConversations: 6,
      manifestVersion: "wp5-phase-c-pilot-manifest-v2",
      summaryVersion: "wp5-phase-c-pilot-summary-v2",
    };
const RESERVED_NEXT_CALL_THB = 5;

function requireEnvironment(names: string[]) {
  const missing = names.filter((name) => !process.env[name]?.trim());
  if (missing.length) {
    throw new Error(`Missing required environment: ${missing.join(", ")}`);
  }
}

async function writeJson(filePath: string, value: unknown) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readCheckpoint(filePath: string): Promise<PhaseCCheckpoint | null> {
  try {
    return phaseCCheckpointSchema.parse(JSON.parse(await readFile(filePath, "utf8")));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function main() {
  requireEnvironment([
    "PG_HOST",
    "PG_PORT",
    "PG_USER",
    "PG_PASSWORD",
    "PG_DATABASE",
    "OPENAI_API_KEY",
    "MODEL_RUN_USD_TO_THB",
    "MODEL_RUN_EXCHANGE_RATE_VERSION",
  ]);
  process.env.MODEL_RUN_METRICS_ENABLED = "true";
  process.env.MODEL_RUN_EXPERIMENT_ID = RUN_CONFIG.experimentId;
  process.env.MODEL_RUN_HARD_LIMIT_THB = String(RUN_CONFIG.hardLimitThb);

  const pool = new Pool({
    host: process.env.PG_HOST,
    port: Number(process.env.PG_PORT),
    user: process.env.PG_USER,
    password: process.env.PG_PASSWORD,
    database: process.env.PG_DATABASE,
    ssl: { rejectUnauthorized: false },
    max: 2,
    connectionTimeoutMillis: 5000,
  });
  const outputDirectory = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    RUN_CONFIG.experimentId
  );
  const rawDirectory = path.join(outputDirectory, "raw");
  await mkdir(rawDirectory, { recursive: true });

  const fullSchedule = buildPhaseCSchedule();
  assertPhaseCExperimentIsolation(fullSchedule);
  const schedule = fullSchedule.filter((run) =>
    RUN_CONFIG.profileIds.has(run.profileId)
  );
  const results: unknown[] = [];
  try {
    await writeJson(path.join(outputDirectory, "manifest.json"), {
      schemaVersion: RUN_CONFIG.manifestVersion,
      experimentId: RUN_CONFIG.experimentId,
      checkpointVersion: PHASE_C_CHECKPOINT_VERSION,
      createdAt: new Date().toISOString(),
      profileIds: [...RUN_CONFIG.profileIds],
      plannedConversations: RUN_CONFIG.plannedConversations,
      provider: "openai",
      model: "gpt-5.6-luna",
      hardLimitThb: RUN_CONFIG.hardLimitThb,
      technicalRetryLimit: 1,
      qualityRetryLimit: 0,
      storesContentInSupabase: false,
      schedule: schedule.map((run) => ({
        runId: run.runId,
        profileId: run.profileId,
        conditionId: run.conditionId,
        callId: run.callId,
        checkpointFile: run.checkpointFile,
        candidateExposureKey: run.candidateExposureKey,
      })),
    });

    for (const run of schedule) {
      const fixture = PHASE_C_FIXTURES.find((item) => item.profileId === run.profileId);
      if (!fixture) throw new Error(`Missing Phase C fixture ${run.profileId}`);
      const checkpointPath = path.join(rawDirectory, `${run.checkpointFile}.checkpoint.json`);
      const existing = await readCheckpoint(checkpointPath);
      const spentBefore = await pool.query<{ total: string }>(
        `SELECT COALESCE(SUM(estimated_cost_thb), 0)::text AS total
         FROM model_run_metrics
         WHERE experiment_id = $1 AND status = 'success'`,
        [RUN_CONFIG.experimentId]
      );
      const recordedCostThb = Number(spentBefore.rows[0]?.total ?? "0");
      const session = await pool.query<{ id: string }>(
        `INSERT INTO chat_sessions (title, user_id)
         VALUES ($1, NULL) RETURNING id`,
        [`WP5 Phase C ${isFullRun ? "full" : "pilot v2"} ${run.runId}`]
      );
      const sessionId = session.rows[0].id;
      enterModelRunContext({
        sessionId,
        experimentId: RUN_CONFIG.experimentId,
      });
      const model = createPhaseCLiveModel();
      try {
        const checkpoint = await executePhaseCScheduledRun({
          run,
          checkpoint: existing,
          spentThb: recordedCostThb,
          estimatedNextCallThb: RESERVED_NEXT_CALL_THB,
          hardLimitThb: RUN_CONFIG.hardLimitThb,
          async executeCall() {
            const metricCountBefore = await pool.query<{ count: string }>(
              `SELECT COUNT(*)::text AS count FROM model_run_metrics
               WHERE experiment_id = $1 AND session_id = $2::uuid`,
              [RUN_CONFIG.experimentId, sessionId]
            );
            const result = await executePhaseCLiveCall({ model, run, fixture });
            const metricCountAfter = await pool.query<{ count: string }>(
              `SELECT COUNT(*)::text AS count FROM model_run_metrics
               WHERE experiment_id = $1 AND session_id = $2::uuid
                 AND status = 'success'
                 AND input_tokens IS NOT NULL
                 AND output_tokens IS NOT NULL
                 AND estimated_cost_thb IS NOT NULL`,
              [RUN_CONFIG.experimentId, sessionId]
            );
            if (
              Number(metricCountAfter.rows[0]?.count ?? "0") <=
              Number(metricCountBefore.rows[0]?.count ?? "0")
            ) {
              throw new Error("Phase C model metrics were not recorded");
            }
            return result;
          },
          persistCheckpoint(value) {
            return writeJson(checkpointPath, value);
          },
        });
        const metrics = await pool.query<{
          latency_ms: number;
          status: string;
          input_tokens: string | null;
          output_tokens: string | null;
          estimated_cost_thb: string | null;
          error_code: string | null;
        }>(
          `SELECT latency_ms, status, input_tokens::text, output_tokens::text,
                  estimated_cost_thb::text, error_code
           FROM model_run_metrics
           WHERE experiment_id = $1 AND session_id = $2::uuid
           ORDER BY created_at`,
          [RUN_CONFIG.experimentId, sessionId]
        );
        const estimatedCostThb = metrics.rows.reduce(
          (sum, row) => sum + Number(row.estimated_cost_thb ?? "0"),
          0
        );
        const latencyMs = metrics.rows.reduce((sum, row) => sum + row.latency_ms, 0);
        const hasEvaluableOutput =
          checkpoint.rawOutput !== null &&
          phaseCLiveOutputSchema.safeParse(checkpoint.rawOutput).success;
        const result = {
          schemaVersion: "wp5-phase-c-run-v2",
          experimentId: RUN_CONFIG.experimentId,
          runId: run.runId,
          profileId: run.profileId,
          conditionId: run.conditionId,
          checkpoint,
          metrics: metrics.rows,
          estimatedCostThb,
          ...(hasEvaluableOutput
            ? {
                evaluation: buildPhaseCPilotEvaluation({
                  run,
                  fixture,
                  checkpoint,
                  modelCalls: metrics.rows.length,
                  latencyMs,
                  estimatedCostThb,
                }),
              }
            : {}),
        };
        results.push(result);
        await writeJson(
          path.join(rawDirectory, `${run.conditionId}__${run.profileId}.result.json`),
          result
        );
      } finally {
        await pool.query(`DELETE FROM chat_sessions WHERE id = $1::uuid`, [sessionId]);
      }
    }

    const totals = await pool.query<{
      calls: string;
      input_tokens: string;
      output_tokens: string;
      latency_ms: string;
      total_cost_thb: string;
    }>(
      `SELECT COUNT(*)::text AS calls,
              COALESCE(SUM(input_tokens), 0)::text AS input_tokens,
              COALESCE(SUM(output_tokens), 0)::text AS output_tokens,
              COALESCE(SUM(latency_ms), 0)::text AS latency_ms,
              COALESCE(SUM(estimated_cost_thb), 0)::text AS total_cost_thb
       FROM model_run_metrics WHERE experiment_id = $1`,
      [RUN_CONFIG.experimentId]
    );
    const summary = {
      schemaVersion: RUN_CONFIG.summaryVersion,
      experimentId: RUN_CONFIG.experimentId,
      generatedAt: new Date().toISOString(),
      plannedConversations: schedule.length,
      completedConversations: results.length,
      modelCalls: Number(totals.rows[0]?.calls ?? "0"),
      inputTokens: Number(totals.rows[0]?.input_tokens ?? "0"),
      outputTokens: Number(totals.rows[0]?.output_tokens ?? "0"),
      summedLatencyMs: Number(totals.rows[0]?.latency_ms ?? "0"),
      totalCostThb: Number(totals.rows[0]?.total_cost_thb ?? "0"),
      hardLimitThb: RUN_CONFIG.hardLimitThb,
      accessIsolationPassed: true,
      candidateExposureParityPassed: true,
      storesContentInSupabase: false,
      results,
    };
    await writeJson(path.join(outputDirectory, "summary.json"), summary);
    console.log(JSON.stringify({
      experimentId: RUN_CONFIG.experimentId,
      completedConversations: summary.completedConversations,
      modelCalls: summary.modelCalls,
      totalCostThb: summary.totalCostThb,
      outputDirectory,
    }));
  } finally {
    await pool.end();
    await closeDatabasePool();
  }
}

main().catch((error) => {
  console.error(JSON.stringify({
    name: error instanceof Error ? error.name : "Error",
    message: error instanceof Error ? error.message : "unknown failure",
  }));
  process.exitCode = 1;
});
