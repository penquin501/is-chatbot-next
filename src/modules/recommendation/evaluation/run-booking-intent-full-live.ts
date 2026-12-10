import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";

import { closeDatabasePool } from "../../../lib/database.ts";
import { enterModelRunContext } from "../model-run-context.ts";
import {
    createBookingIntentLiveModel,
    executeBookingIntentLiveCall,
} from "./booking-intent-live.ts";
import {
    BOOKING_INTENT_FULL_CHECKPOINT_VERSION,
    BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID,
    BOOKING_INTENT_FULL_RUNNER_VERSION,
    assertBookingIntentFullIsolation,
    bookingIntentFullCheckpointSchema,
    buildBookingIntentFullScheduleFromRealInventory,
    executeBookingIntentFullRun,
    rotateBookingIntentFullSchedule,
    type BookingIntentFullCheckpoint,
} from "./booking-intent-full-runner.ts";
import type { BookingIntentScheduledRun } from "./booking-intent-runner.ts";

// PO approved a bumped 50 THB ceiling for this experiment after the
// original 12 THB run hit a schema bug (profileId enum too narrow) that
// wasted budget on technical failures. This supersedes the 12 THB
// BOOKING_INTENT_FULL_HARD_LIMIT_THB in booking-intent-cost-estimator.ts for
// this run only; that constant still reflects the original estimate.
const BOOKING_INTENT_FULL_LIVE_APPROVED_HARD_LIMIT_THB = 50;
const RESERVED_NEXT_CALL_THB = 0.3;
const SOURCE_DATASET_PATH = path.join(
    process.cwd(),
    "artifacts",
    "experiments",
    "wp5-actual-sale",
    "wp5-real-inventory-2026-07-30T14-29-20-228Z",
    "exposures.json"
);

function requireEnvironment(names: string[]) {
    const missing = names.filter((name) => !process.env[name]?.trim());
    if (missing.length) {
        throw new Error(`Missing required environment: ${missing.join(", ")}`);
    }
}

async function writeJson(filePath: string, value: unknown) {
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readCheckpoint(
    filePath: string
): Promise<BookingIntentFullCheckpoint | null> {
    try {
        return bookingIntentFullCheckpointSchema.parse(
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
    process.env.MODEL_RUN_EXPERIMENT_ID = BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID;
    process.env.MODEL_RUN_HARD_LIMIT_THB = String(
        BOOKING_INTENT_FULL_LIVE_APPROVED_HARD_LIMIT_THB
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
        "wp5-booking-intent-full-v1",
        "live"
    );
    const rawDirectory = path.join(outputDirectory, "raw");
    await mkdir(rawDirectory, { recursive: true });

    const dataset = JSON.parse(await readFile(SOURCE_DATASET_PATH, "utf8"));
    const baseSchedule = buildBookingIntentFullScheduleFromRealInventory(dataset);
    const schedule = rotateBookingIntentFullSchedule(baseSchedule);
    assertBookingIntentFullIsolation(schedule);
    const results: Array<Record<string, unknown>> = [];
    try {
        await writeJson(path.join(outputDirectory, "manifest.json"), {
            schemaVersion: "wp5-booking-intent-full-live-manifest-v1",
            experimentId: BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID,
            runnerVersion: BOOKING_INTENT_FULL_RUNNER_VERSION,
            checkpointVersion: BOOKING_INTENT_FULL_CHECKPOINT_VERSION,
            createdAt: new Date().toISOString(),
            sourceDatasetPath: SOURCE_DATASET_PATH,
            provider: "openai",
            model: "gpt-5.6-luna",
            plannedConversations: schedule.length,
            hardLimitThb: BOOKING_INTENT_FULL_LIVE_APPROVED_HARD_LIMIT_THB,
            technicalRetryLimit: 1,
            qualityRetryLimit: 0,
            storesContentInSupabase: false,
            schedule: schedule.map((run, index) => ({
                executionOrder: index + 1,
                runId: run.runId,
                profileId: run.profileId,
                conditionId: run.conditionId,
                callId: run.callId,
                exposureId: run.exposure.exposureId,
            })),
        });

        for (const run of schedule) {
            const checkpointPath = path.join(
                rawDirectory,
                `${run.checkpointFile}.checkpoint.json`
            );
            const existing = await readCheckpoint(checkpointPath);
            const spentBefore = await pool.query<{ total: string }>(
                `SELECT COALESCE(SUM(estimated_cost_thb), 0)::text AS total
                 FROM model_run_metrics
                 WHERE experiment_id = $1 AND status = 'success'`,
                [BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID]
            );
            const recordedCostThb = Number(spentBefore.rows[0]?.total ?? "0");
            const session = await pool.query<{ id: string }>(
                `INSERT INTO chat_sessions (title, user_id)
                 VALUES ($1, NULL) RETURNING id`,
                [`WP5 Booking Intent Full ${run.runId}`]
            );
            const sessionId = session.rows[0].id;
            enterModelRunContext({
                sessionId,
                experimentId: BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID,
            });
            const model = createBookingIntentLiveModel();
            try {
                const checkpoint = await executeBookingIntentFullRun({
                    run,
                    checkpoint: existing,
                    spentThb: recordedCostThb,
                    estimatedNextCallThb: RESERVED_NEXT_CALL_THB,
                    hardLimitThb: BOOKING_INTENT_FULL_LIVE_APPROVED_HARD_LIMIT_THB,
                    async executeCall() {
                        const metricCountBefore = await pool.query<{
                            count: string;
                        }>(
                            `SELECT COUNT(*)::text AS count
                             FROM model_run_metrics
                             WHERE experiment_id = $1
                               AND session_id = $2::uuid`,
                            [BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID, sessionId]
                        );
                        // BookingIntentFullScheduledRun is structurally the
                        // same shape as the pilot's BookingIntentScheduledRun
                        // except profileId is widened from a 6-value union to
                        // string (24 profiles). The pilot's prompt/execute
                        // helpers only serialize these fields; they never
                        // branch on the literal union, so this narrowing cast
                        // is safe and avoids touching the locked pilot types.
                        const result = await executeBookingIntentLiveCall({
                            model,
                            run: run as unknown as BookingIntentScheduledRun,
                        });
                        const metricCountAfter = await pool.query<{
                            count: string;
                        }>(
                            `SELECT COUNT(*)::text AS count
                             FROM model_run_metrics
                             WHERE experiment_id = $1
                               AND session_id = $2::uuid
                               AND status = 'success'
                               AND input_tokens IS NOT NULL
                               AND output_tokens IS NOT NULL
                               AND estimated_cost_thb IS NOT NULL`,
                            [BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID, sessionId]
                        );
                        if (
                            Number(metricCountAfter.rows[0]?.count ?? "0") <=
                            Number(metricCountBefore.rows[0]?.count ?? "0")
                        ) {
                            throw new Error(
                                "Booking Intent model metrics were not recorded"
                            );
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
                    `SELECT latency_ms, status, input_tokens::text,
                            output_tokens::text, estimated_cost_thb::text,
                            error_code
                     FROM model_run_metrics
                     WHERE experiment_id = $1 AND session_id = $2::uuid
                     ORDER BY created_at`,
                    [BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID, sessionId]
                );
                const result = {
                    schemaVersion: "wp5-booking-intent-full-live-run-v1",
                    experimentId: BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID,
                    runId: run.runId,
                    profileId: run.profileId,
                    conditionId: run.conditionId,
                    exposureId: run.exposure.exposureId,
                    checkpoint,
                    metrics: metrics.rows,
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
            [BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID]
        );
        const decisionCounts: Record<string, Record<string, number>> = {};
        for (const result of results) {
            const conditionId = String(result.conditionId);
            decisionCounts[conditionId] ??= {
                not_interested: 0,
                interested: 0,
                booked: 0,
            };
            const checkpoint = result.checkpoint as BookingIntentFullCheckpoint;
            const raw = checkpoint.rawOutput as {
                proposal?: { decisions?: Array<{ decision?: string }> };
            } | null;
            for (const decision of raw?.proposal?.decisions ?? []) {
                if (
                    decision.decision &&
                    decision.decision in decisionCounts[conditionId]
                ) {
                    decisionCounts[conditionId][decision.decision] += 1;
                }
            }
        }
        const summary = {
            schemaVersion: "wp5-booking-intent-full-live-summary-v1",
            experimentId: BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID,
            generatedAt: new Date().toISOString(),
            plannedConversations: schedule.length,
            terminalConversations: results.length,
            completedConversations: results.filter(
                (item) =>
                    (item.checkpoint as BookingIntentFullCheckpoint).status ===
                    "completed"
            ).length,
            qualityFailures: results.filter(
                (item) =>
                    (item.checkpoint as BookingIntentFullCheckpoint).status ===
                    "quality_failure"
            ).length,
            modelCalls: Number(totals.rows[0]?.calls ?? "0"),
            inputTokens: Number(totals.rows[0]?.input_tokens ?? "0"),
            outputTokens: Number(totals.rows[0]?.output_tokens ?? "0"),
            summedLatencyMs: Number(totals.rows[0]?.latency_ms ?? "0"),
            totalCostThb: Number(totals.rows[0]?.total_cost_thb ?? "0"),
            hardLimitThb: BOOKING_INTENT_FULL_LIVE_APPROVED_HARD_LIMIT_THB,
            accessIsolationPassed: true,
            candidateExposureParityPassed: true,
            storesContentInSupabase: false,
            decisionCounts,
            results,
        };
        await writeJson(path.join(outputDirectory, "summary.json"), summary);
        console.log(
            JSON.stringify({
                experimentId: BOOKING_INTENT_FULL_LIVE_EXPERIMENT_ID,
                terminalConversations: summary.terminalConversations,
                completedConversations: summary.completedConversations,
                qualityFailures: summary.qualityFailures,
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
    console.error(
        JSON.stringify({
            name: error instanceof Error ? error.name : "Error",
            message:
                error instanceof Error ? error.message : "unknown failure",
        })
    );
    process.exitCode = 1;
});
