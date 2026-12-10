import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";

import { closeDatabasePool } from "../../../lib/database.ts";
import { enterModelRunContext } from "../model-run-context.ts";
import {
    buildPhaseBPilotEvaluation,
    createPhaseBLiveModel,
    executePhaseBLiveCall,
} from "./phase-b-live.ts";
import {
    PHASE_B_CHECKPOINT_VERSION,
    PhaseBBudgetLimitError,
    assertPhaseBBudget,
    buildPhaseBSchedule,
    executePhaseBScheduledRun,
    phaseBCheckpointSchema,
    type PhaseBCheckpoint,
} from "./phase-b-runner.ts";

const isFullRun = process.env.WP5_PHASE_B_RUN_SCOPE === "full";
const RUN_CONFIG = isFullRun
    ? {
          experimentId: "wp5-b-full-v1",
          profileIds: null,
          hardLimitThb: 900,
          plannedConversations: 24,
          summaryVersion: "wp5-phase-b-full-summary-v1",
          runVersion: "wp5-phase-b-full-run-v1",
      }
    : {
          experimentId: "wp5-b-pilot-v2",
          profileIds: new Set(["SP-C-01", "SP-A-04"]),
          hardLimitThb: 100,
          plannedConversations: 6,
          summaryVersion: "wp5-phase-b-pilot-summary-v1",
          runVersion: "wp5-phase-b-pilot-run-v1",
      };
const RESERVED_NEXT_CALL_THB = 5;

function requireEnvironment(names: string[]) {
    const missing = names.filter((name) => !process.env[name]?.trim());
    if (missing.length > 0) {
        throw new Error(`Missing required environment: ${missing.join(", ")}`);
    }
}

async function writeJson(filePath: string, value: unknown) {
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readCheckpoint(
    filePath: string
): Promise<PhaseBCheckpoint | null> {
    try {
        return phaseBCheckpointSchema.parse(
            JSON.parse(await readFile(filePath, "utf8"))
        );
    } catch (error) {
        if (
            error &&
            typeof error === "object" &&
            "code" in error &&
            error.code === "ENOENT"
        ) {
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
    process.env.MODEL_RUN_HARD_LIMIT_THB = String(
        RUN_CONFIG.hardLimitThb
    );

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

    const schedule = buildPhaseBSchedule().filter(
        (run) =>
            RUN_CONFIG.profileIds === null ||
            RUN_CONFIG.profileIds.has(run.profileId)
    );
    const results: unknown[] = [];
    try {
        for (const run of schedule) {
            const checkpointPath = path.join(
                rawDirectory,
                `${run.conditionId}__${run.profileId}.checkpoint.json`
            );
            const session = await pool.query<{ id: string }>(
                `INSERT INTO chat_sessions (title, user_id)
                 VALUES ($1, NULL)
                 RETURNING id`,
                [`WP5 Phase B pilot ${run.runId}`]
            );
            const sessionId = session.rows[0].id;
            let observedMetricRows = 0;
            enterModelRunContext({
                sessionId,
                experimentId: RUN_CONFIG.experimentId,
            });
            // Instrumentation captures the active metadata context when the
            // model is created, so construction must happen inside each run.
            const model = createPhaseBLiveModel();
            try {
                const checkpoint = await executePhaseBScheduledRun({
                    run,
                    checkpoint: await readCheckpoint(checkpointPath),
                    dependencies: {
                        async beforeCall() {
                            const spent = await pool.query<{
                                total: string;
                            }>(
                                `SELECT COALESCE(SUM(estimated_cost_thb), 0)::text AS total
                                 FROM model_run_metrics
                                 WHERE experiment_id = $1
                                   AND status = 'success'`,
                                [RUN_CONFIG.experimentId]
                            );
                            try {
                                assertPhaseBBudget({
                                    recordedCostThb: Number(
                                        spent.rows[0]?.total ?? "0"
                                    ),
                                    reservedNextCallThb:
                                        RESERVED_NEXT_CALL_THB,
                                    hardLimitThb: RUN_CONFIG.hardLimitThb,
                                });
                            } catch (error) {
                                if (error instanceof PhaseBBudgetLimitError) {
                                    throw error;
                                }
                                throw error;
                            }
                        },
                        async executeCall({ call, completedCalls }) {
                            const result = await executePhaseBLiveCall({
                                model,
                                run,
                                call,
                                completedCalls,
                            });
                            const metricCheck = await pool.query<{
                                count: string;
                                status: string | null;
                                input_tokens: string | null;
                                output_tokens: string | null;
                                estimated_cost_thb: string | null;
                            }>(
                                `SELECT
                                     COUNT(*)::text AS count,
                                     (ARRAY_AGG(status ORDER BY created_at DESC))[1] AS status,
                                     (ARRAY_AGG(input_tokens::text ORDER BY created_at DESC))[1] AS input_tokens,
                                     (ARRAY_AGG(output_tokens::text ORDER BY created_at DESC))[1] AS output_tokens,
                                     (ARRAY_AGG(estimated_cost_thb::text ORDER BY created_at DESC))[1] AS estimated_cost_thb
                                 FROM model_run_metrics
                                 WHERE experiment_id = $1
                                   AND session_id = $2::uuid`,
                                [RUN_CONFIG.experimentId, sessionId]
                            );
                            const latest = metricCheck.rows[0];
                            const count = Number(latest?.count ?? "0");
                            if (
                                count <= observedMetricRows ||
                                latest?.status !== "success" ||
                                latest.input_tokens === null ||
                                latest.output_tokens === null ||
                                latest.estimated_cost_thb === null
                            ) {
                                return {
                                    status: "quality_failure" as const,
                                    rawOutput: {
                                        code: "metrics_not_recorded",
                                        callId: call.callId,
                                    },
                                };
                            }
                            observedMetricRows = count;
                            return result;
                        },
                        persistCheckpoint: (value) =>
                            writeJson(checkpointPath, value),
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
                    `SELECT latency_ms, status, input_tokens::text,
                            output_tokens::text, estimated_cost_thb::text,
                            error_code
                     FROM model_run_metrics
                     WHERE experiment_id = $1
                       AND session_id = $2::uuid
                     ORDER BY created_at`,
                    [RUN_CONFIG.experimentId, sessionId]
                );
                const estimatedCostThb = metrics.rows.reduce(
                    (sum, item) =>
                        sum + Number(item.estimated_cost_thb ?? "0"),
                    0
                );
                const evaluated =
                    checkpoint.status === "completed"
                        ? buildPhaseBPilotEvaluation({
                              run,
                              checkpoint,
                              estimatedCostThb,
                          })
                        : null;
                const result = {
                    schemaVersion: RUN_CONFIG.runVersion,
                    experimentId: RUN_CONFIG.experimentId,
                    runId: run.runId,
                    profileId: run.profileId,
                    conditionId: run.conditionId,
                    checkpoint,
                    metrics: metrics.rows,
                    estimatedCostThb,
                    ...evaluated,
                };
                results.push(result);
                await writeJson(
                    path.join(
                        rawDirectory,
                        `${run.conditionId}__${run.profileId}.result.json`
                    ),
                    result
                );
            } finally {
                await pool.query(
                    `DELETE FROM chat_sessions WHERE id = $1::uuid`,
                    [sessionId]
                );
            }
        }

        const total = await pool.query<{
            calls: string;
            total_cost_thb: string;
        }>(
            `SELECT COUNT(*)::text AS calls,
                    COALESCE(SUM(estimated_cost_thb), 0)::text AS total_cost_thb
             FROM model_run_metrics
             WHERE experiment_id = $1`,
            [RUN_CONFIG.experimentId]
        );
        const summary = {
            schemaVersion: RUN_CONFIG.summaryVersion,
            experimentId: RUN_CONFIG.experimentId,
            checkpointVersion: PHASE_B_CHECKPOINT_VERSION,
            generatedAt: new Date().toISOString(),
            profiles:
                RUN_CONFIG.profileIds === null
                    ? [...new Set(schedule.map((run) => run.profileId))]
                    : [...RUN_CONFIG.profileIds],
            plannedConversations: RUN_CONFIG.plannedConversations,
            completedConversations: results.length,
            modelCalls: Number(total.rows[0]?.calls ?? "0"),
            totalCostThb: Number(
                total.rows[0]?.total_cost_thb ?? "0"
            ),
            hardLimitThb: RUN_CONFIG.hardLimitThb,
            storesContentInSupabase: false,
            rawContentLocation: rawDirectory,
            results,
        };
        await writeJson(path.join(outputDirectory, "summary.json"), summary);
        console.log(
            JSON.stringify({
                experimentId: summary.experimentId,
                completedConversations: summary.completedConversations,
                modelCalls: summary.modelCalls,
                totalCostThb: summary.totalCostThb,
                outputDirectory,
            })
        );
    } finally {
        await pool.end();
        await closeDatabasePool();
    }
}

main().catch((error) => {
    const record =
        error && typeof error === "object"
            ? (error as Record<string, unknown>)
            : {};
    console.error(
        JSON.stringify({
            name: error instanceof Error ? error.name : "Error",
            code:
                typeof record.code === "string"
                    ? record.code
                    : "phase_b_pilot_failed",
            message:
                error instanceof Error ? error.message : "unknown failure",
        })
    );
    process.exitCode = 1;
});
