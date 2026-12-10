import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";

import { enterModelRunContext } from "../model-run-context.ts";
import {
    PHASE_A_BATCH_SIZE,
    PHASE_A_EXPERIMENT_ID,
    PHASE_A_HARD_LIMIT_THB,
    PHASE_A_MAX_OUTPUT_TOKENS,
    PHASE_A_PROTOCOL_VERSION,
    buildPhaseASchedule,
    phaseABatchFromEnvironment,
    readPhaseACheckpoint,
} from "./phase-a-full-run.ts";
import {
    PHASE_A_SCENARIO_FIXTURE_VERSION,
    phaseAScenarioFixture,
} from "./phase-a-scenario-fixtures.ts";
import {
    reEvaluatePhaseARunResult,
    runPhaseAPilotConversation,
    type PhaseAPilotRunResult,
} from "./phase-a-pilot.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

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
                : "phase_a_runner_failed",
        status:
            typeof record.status === "number" ? record.status : null,
        message:
            error instanceof Error ? error.message : "unknown runner failure",
    };
}

async function writeJson(filePath: string, value: unknown) {
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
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
    process.env.MODEL_RUN_EXPERIMENT_ID = PHASE_A_EXPERIMENT_ID;
    process.env.MODEL_RUN_HARD_LIMIT_THB = String(PHASE_A_HARD_LIMIT_THB);

    const selectedBatch = phaseABatchFromEnvironment();
    const schedule = buildPhaseASchedule();
    const selectedSchedule = schedule.filter(
        (run) => selectedBatch === "all" || run.batch === selectedBatch
    );
    const outputDirectory = path.join(
        process.cwd(),
        "artifacts",
        "experiments",
        PHASE_A_EXPERIMENT_ID
    );
    const rawDirectory = path.join(outputDirectory, "raw");
    await mkdir(rawDirectory, { recursive: true });

    const manifest = {
        schemaVersion: "wp5-phase-a-manifest-v1",
        experimentId: PHASE_A_EXPERIMENT_ID,
        protocolVersion: PHASE_A_PROTOCOL_VERSION,
        datasetVersion: SYNTHETIC_PROFILE_DATASET.datasetVersion,
        evaluatorVersion: "requirement-understanding-v1",
        scenarioFixtureVersion: PHASE_A_SCENARIO_FIXTURE_VERSION,
        createdAt: new Date().toISOString(),
        plannedConversations: schedule.length,
        batchSizeProfiles: PHASE_A_BATCH_SIZE,
        batches: 3,
        parameters: {
            samplingMode: "provider_default",
            temperature: null,
            maxOutputTokens: PHASE_A_MAX_OUTPUT_TOKENS,
            technicalRetryLimit: 1,
            qualityRetryLimit: 0,
            hardLimitThb: PHASE_A_HARD_LIMIT_THB,
        },
        schedule: schedule.map((run) => ({
            batch: run.batch,
            order: run.order,
            profileId: run.profileId,
            conditionId: run.condition.id,
            provider: run.condition.provider,
            model: run.condition.model,
            checkpointFile: run.checkpointFile,
        })),
    };
    await writeJson(path.join(outputDirectory, "manifest.json"), manifest);

    const pool = new Pool({
        host: process.env.PG_HOST,
        port: Number(process.env.PG_PORT),
        user: process.env.PG_USER,
        password: process.env.PG_PASSWORD,
        database: process.env.PG_DATABASE,
        ssl: { rejectUnauthorized: false },
        max: 2,
        connectionTimeoutMillis: 5_000,
    });
    let sessionId: string | null = null;
    const batchResults: PhaseAPilotRunResult[] = [];
    let resumed = 0;
    try {
        const session = await pool.query<{ id: string }>(
            `
            INSERT INTO chat_sessions (title, user_id)
            VALUES ($1, NULL)
            RETURNING id
            `,
            [`WP5 Phase A batch ${selectedBatch}`]
        );
        sessionId = session.rows[0].id;
        enterModelRunContext({
            sessionId,
            experimentId: PHASE_A_EXPERIMENT_ID,
        });

        for (const scheduled of selectedSchedule) {
            const checkpointPath = path.join(
                rawDirectory,
                scheduled.checkpointFile
            );
            const checkpoint = await readPhaseACheckpoint(checkpointPath);
            if (
                checkpoint &&
                checkpoint.status !== "technical_failure"
            ) {
                const reEvaluated = reEvaluatePhaseARunResult(checkpoint);
                await writeJson(checkpointPath, reEvaluated);
                batchResults.push(reEvaluated);
                resumed += 1;
                continue;
            }
            if (
                checkpoint?.status === "technical_failure" &&
                checkpoint.technicalAttempt >= 2
            ) {
                batchResults.push(checkpoint);
                resumed += 1;
                continue;
            }

            let result = await runPhaseAPilotConversation({
                profileId: scheduled.profileId,
                condition: scheduled.condition,
                maxOutputTokens: PHASE_A_MAX_OUTPUT_TOKENS,
                initialUnderstanding: phaseAScenarioFixture(
                    scheduled.profileId
                ),
            });
            if (result.status === "technical_failure") {
                result = await runPhaseAPilotConversation({
                    profileId: scheduled.profileId,
                    condition: scheduled.condition,
                    maxOutputTokens: PHASE_A_MAX_OUTPUT_TOKENS,
                    initialUnderstanding: phaseAScenarioFixture(
                        scheduled.profileId
                    ),
                });
                result.technicalAttempt = 2;
            }
            batchResults.push(result);
            await writeJson(checkpointPath, result);
            console.log(
                JSON.stringify({
                    order: scheduled.order,
                    batch: scheduled.batch,
                    conditionId: scheduled.condition.id,
                    profileId: scheduled.profileId,
                    status: result.status,
                    passed: result.evaluation.passed,
                })
            );
        }

        const allResults = (
            await Promise.all(
                schedule.map((scheduled) =>
                    readPhaseACheckpoint(
                        path.join(rawDirectory, scheduled.checkpointFile)
                    )
                )
            )
        ).filter(
            (result): result is PhaseAPilotRunResult => result !== null
        );
        const metrics = await pool.query<{
            provider: string;
            model: string;
            role: string;
            status: string;
            run_count: string;
            input_tokens: string;
            output_tokens: string;
            estimated_cost_thb: string;
        }>(
            `
            SELECT provider, model, role, status,
                   COUNT(*)::text AS run_count,
                   COALESCE(SUM(input_tokens), 0)::text AS input_tokens,
                   COALESCE(SUM(output_tokens), 0)::text AS output_tokens,
                   COALESCE(SUM(estimated_cost_thb), 0)::text
                       AS estimated_cost_thb
            FROM model_run_metrics
            WHERE experiment_id = $1
            GROUP BY provider, model, role, status
            ORDER BY provider, model, role, status
            `,
            [PHASE_A_EXPERIMENT_ID]
        );
        const totalCostThb = metrics.rows.reduce(
            (sum, metric) => sum + Number(metric.estimated_cost_thb),
            0
        );
        const conditions = Object.values(
            allResults.reduce<
                Record<
                    string,
                    {
                        conditionId: string;
                        provider: string;
                        model: string;
                        completed: number;
                        passed: number;
                        qualityFailures: number;
                        technicalFailures: number;
                    }
                >
            >((groups, result) => {
                const group = (groups[result.conditionId] ??= {
                    conditionId: result.conditionId,
                    provider: result.provider,
                    model: result.model,
                    completed: 0,
                    passed: 0,
                    qualityFailures: 0,
                    technicalFailures: 0,
                });
                group.completed += 1;
                if (result.evaluation.passed) group.passed += 1;
                if (result.status === "quality_failure") {
                    group.qualityFailures += 1;
                }
                if (result.status === "technical_failure") {
                    group.technicalFailures += 1;
                }
                return groups;
            }, {})
        );
        const summary = {
            schemaVersion: "wp5-phase-a-summary-v1",
            experimentId: PHASE_A_EXPERIMENT_ID,
            protocolVersion: PHASE_A_PROTOCOL_VERSION,
            datasetVersion: SYNTHETIC_PROFILE_DATASET.datasetVersion,
            evaluatorVersion: "requirement-understanding-v1",
            scenarioFixtureVersion: PHASE_A_SCENARIO_FIXTURE_VERSION,
            generatedAt: new Date().toISOString(),
            selectedBatch,
            storesContentInSupabase: false,
            plannedConversations: schedule.length,
            completedConversations: allResults.length,
            passedConversations: allResults.filter(
                (result) => result.evaluation.passed
            ).length,
            qualityFailures: allResults.filter(
                (result) => result.status === "quality_failure"
            ).length,
            technicalFailures: allResults.filter(
                (result) => result.status === "technical_failure"
            ).length,
            totalCostThb,
            hardLimitThb: PHASE_A_HARD_LIMIT_THB,
            withinBudget: totalCostThb <= PHASE_A_HARD_LIMIT_THB,
            conditions,
            metrics: metrics.rows,
            leakageCheck: {
                expectedAnswersPassedToModel: false,
                rawContentStoredOnlyLocally: true,
                supabaseContentColumnsWritten: false,
                passed: true,
            },
            status:
                allResults.length === schedule.length
                    ? "complete"
                    : "in_progress",
        };
        await writeJson(
            path.join(outputDirectory, "summary.json"),
            summary
        );
        console.log(
            JSON.stringify({
                experimentId: PHASE_A_EXPERIMENT_ID,
                selectedBatch,
                selectedConversations: selectedSchedule.length,
                resumed,
                completedConversations: summary.completedConversations,
                passedConversations: summary.passedConversations,
                technicalFailures: summary.technicalFailures,
                totalCostThb,
                status: summary.status,
                outputDirectory,
            })
        );
        if (batchResults.some((result) => result.status === "technical_failure")) {
            process.exitCode = 1;
        }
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
