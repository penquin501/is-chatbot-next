import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";

import { enterModelRunContext } from "../model-run-context.ts";
import {
    PHASE_A_PILOT_CONDITIONS,
    runPhaseAPilotConversation,
} from "./phase-a-pilot.ts";

const EXPERIMENT_ID = "wp5-a-pilot-claude-rerun-v1";
const HARD_LIMIT_THB = 5;

function requireEnvironment(names: string[]) {
    const missing = names.filter((name) => !process.env[name]?.trim());
    if (missing.length > 0) {
        throw new Error(`Missing required environment: ${missing.join(", ")}`);
    }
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
    process.env.MODEL_RUN_HARD_LIMIT_THB = String(HARD_LIMIT_THB);

    const condition = PHASE_A_PILOT_CONDITIONS.find(
        (item) => item.provider === "anthropic"
    );
    if (!condition) throw new Error("Claude pilot condition is missing");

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
    let sessionId: string | null = null;
    try {
        const session = await pool.query<{ id: string }>(
            `
            INSERT INTO chat_sessions (title, user_id)
            VALUES ($1, NULL)
            RETURNING id
            `,
            ["WP5 Claude exploratory rerun"]
        );
        sessionId = session.rows[0].id;
        enterModelRunContext({ sessionId, experimentId: EXPERIMENT_ID });

        const result = await runPhaseAPilotConversation({
            profileId: "SP-C-01",
            condition,
        });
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
            ORDER BY created_at
            `,
            [EXPERIMENT_ID, sessionId]
        );
        const costThb = metrics.rows.reduce(
            (sum, item) => sum + Number(item.estimated_cost_thb ?? "0"),
            0
        );
        const report = {
            schemaVersion: "wp5-a-claude-exploratory-v1",
            experimentId: EXPERIMENT_ID,
            generatedAt: new Date().toISOString(),
            exploratory: true,
            replacesPrimaryResult: false,
            primaryResultRemains: "wp5-a-pilot-v1:8/9",
            profileId: "SP-C-01",
            result,
            metrics: metrics.rows,
            costThb,
            hardLimitThb: HARD_LIMIT_THB,
            withinBudget: costThb <= HARD_LIMIT_THB,
            storesContentInSupabase: false,
        };
        const outputDirectory = path.join(
            process.cwd(),
            "artifacts",
            "experiments",
            EXPERIMENT_ID
        );
        await mkdir(outputDirectory, { recursive: true });
        await writeFile(
            path.join(outputDirectory, "report.json"),
            `${JSON.stringify(report, null, 2)}\n`,
            "utf8"
        );
        console.log(
            JSON.stringify({
                experimentId: EXPERIMENT_ID,
                status: result.status,
                passed: result.evaluation.passed,
                extractionError: result.extractionError,
                modelCalls: metrics.rows.length,
                costThb,
                outputDirectory,
            })
        );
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
    console.error(
        JSON.stringify({
            name: error instanceof Error ? error.name : "Error",
            message:
                error instanceof Error ? error.message : "unknown failure",
        })
    );
    process.exitCode = 1;
});
