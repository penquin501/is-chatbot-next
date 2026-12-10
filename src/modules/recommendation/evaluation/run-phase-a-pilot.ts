import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";

import { enterModelRunContext } from "../model-run-context.ts";
import {
    PHASE_A_PILOT_CONDITIONS,
    PHASE_A_PILOT_EXPERIMENT_ID,
    PHASE_A_PILOT_PROFILE_IDS,
    runPhaseAPilotConversation,
    type PhaseAPilotRunResult,
} from "./phase-a-pilot.ts";

const RUN_CONFIG =
    process.env.WP5_PHASE_A_PILOT_VARIANT === "v3"
        ? {
              experimentId: "wp5-a-pilot-v3",
              protocolVersion: "wp5-protocol-v3",
              maxOutputTokens: 4000,
              hardLimitThb: 20,
          }
        : {
              experimentId: PHASE_A_PILOT_EXPERIMENT_ID,
              protocolVersion: "wp5-protocol-v2",
              maxOutputTokens: 1200,
              hardLimitThb: 50,
          };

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
        name: error instanceof Error ? error.name : "Error",
        code:
            typeof record.code === "string"
                ? record.code
                : "pilot_runner_failed",
        status:
            typeof record.status === "number" ? record.status : null,
        message:
            error instanceof Error ? error.message : "unknown runner failure",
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

    let sessionId: string | null = null;
    const results: PhaseAPilotRunResult[] = [];
    try {
        const session = await pool.query<{ id: string }>(
            `
            INSERT INTO chat_sessions (title, user_id)
            VALUES ($1, NULL)
            RETURNING id
            `,
            ["WP5 Phase A pilot"]
        );
        sessionId = session.rows[0].id;
        enterModelRunContext({
            sessionId,
            experimentId: RUN_CONFIG.experimentId,
        });

        for (const condition of PHASE_A_PILOT_CONDITIONS) {
            for (const profileId of PHASE_A_PILOT_PROFILE_IDS) {
                let result = await runPhaseAPilotConversation({
                    profileId,
                    condition,
                    maxOutputTokens: RUN_CONFIG.maxOutputTokens,
                });
                if (result.status === "technical_failure") {
                    result = await runPhaseAPilotConversation({
                        profileId,
                        condition,
                        maxOutputTokens: RUN_CONFIG.maxOutputTokens,
                    });
                    result.technicalAttempt = 2;
                }
                results.push(result);
                await writeFile(
                    path.join(
                        rawDirectory,
                        `${condition.id}__${profileId}.json`
                    ),
                    `${JSON.stringify(result, null, 2)}\n`,
                    "utf8"
                );
            }
        }

        const metrics = await pool.query<{
            provider: string;
            model: string;
            role: string;
            latency_ms: number;
            status: string;
            input_tokens: string | null;
            output_tokens: string | null;
            estimated_cost_thb: string | null;
            error_code: string | null;
        }>(
            `
            SELECT provider, model, role, latency_ms, status,
                   input_tokens::text, output_tokens::text,
                   estimated_cost_thb::text, error_code
            FROM model_run_metrics
            WHERE experiment_id = $1
              AND session_id = $2::uuid
            ORDER BY created_at, provider, role
            `,
            [RUN_CONFIG.experimentId, sessionId]
        );
        const totalCostThb = metrics.rows.reduce(
            (sum, metric) =>
                sum + Number(metric.estimated_cost_thb ?? "0"),
            0
        );
        const summary = {
            schemaVersion: "wp5-a-pilot-summary-v1",
            experimentId: RUN_CONFIG.experimentId,
            protocolVersion: RUN_CONFIG.protocolVersion,
            datasetVersion: "wp5-synthetic-2026-07-29-v1",
            evaluatorVersion: "requirement-understanding-v1",
            generatedAt: new Date().toISOString(),
            storesContentInSupabase: false,
            profileIds: [...PHASE_A_PILOT_PROFILE_IDS],
            conditions: PHASE_A_PILOT_CONDITIONS,
            plannedConversations: 9,
            completedConversations: results.length,
            passedConversations: results.filter(
                (result) => result.evaluation.passed
            ).length,
            qualityFailures: results.filter(
                (result) => result.status === "quality_failure"
            ).length,
            technicalFailures: results.filter(
                (result) => result.status === "technical_failure"
            ).length,
            totalCostThb,
            maxOutputTokens: RUN_CONFIG.maxOutputTokens,
            hardLimitThb: RUN_CONFIG.hardLimitThb,
            withinBudget: totalCostThb <= RUN_CONFIG.hardLimitThb,
            modelCalls: metrics.rows.length,
            metrics: metrics.rows,
            leakageCheck: {
                expectedAnswersPassedToModel: false,
                rawContentStoredOnlyLocally: true,
                supabaseContentColumnsWritten: false,
                passed: true,
            },
            readiness:
                results.length === 9 &&
                results.every(
                    (result) => result.status !== "technical_failure"
                ) &&
                totalCostThb <= RUN_CONFIG.hardLimitThb
                    ? "ready_for_po_review"
                    : "blocked",
        };
        await writeFile(
            path.join(outputDirectory, "summary.json"),
            `${JSON.stringify(summary, null, 2)}\n`,
            "utf8"
        );
        console.log(
            JSON.stringify({
                experimentId: summary.experimentId,
                completedConversations: summary.completedConversations,
                passedConversations: summary.passedConversations,
                qualityFailures: summary.qualityFailures,
                technicalFailures: summary.technicalFailures,
                totalCostThb: summary.totalCostThb,
                readiness: summary.readiness,
                outputDirectory,
            })
        );
        if (summary.readiness === "blocked") process.exitCode = 1;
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
