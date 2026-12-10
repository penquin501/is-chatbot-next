import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";

import { enterModelRunContext } from "../model-run-context.ts";
import {
    ROLE_MODEL_CANDIDATES,
    buildRoleEvaluationPilotManifest,
} from "./role-evaluation-manifest.ts";
import {
    buildPilotTokenEstimates,
    buildRoleEvaluationPreflight,
} from "./role-evaluation-preflight.ts";
import {
    buildRoleEvaluationExecutionDryRun,
} from "./role-evaluation-execution-gate.ts";
import {
    ROLE_EVALUATION_RUNNER_VERSION,
    buildRoleEvaluationCallPlan,
    buildRoleEvaluationMessages,
    createRecommendationChatModel,
    evaluateRoleOutput,
    isRetryableTechnicalFailure,
    readRoleEvaluationCheckpoint,
    technicalResult,
    textFromContent,
    writeRoleEvaluationCheckpoint,
    type RoleEvaluationCheckpoint,
} from "./role-evaluation-runner.ts";
import { buildRoleEvaluationPrompt } from "./role-evaluation-prompt-contract.ts";

const EXPERIMENT_ID = "post-wp6-role-model-comparison-pilot-v3";
const MAX_TECHNICAL_ATTEMPTS = 2;
const OUTPUT_DIRECTORY = path.join(
    process.cwd(),
    "artifacts",
    "role-evaluation",
    EXPERIMENT_ID
);
const CHECKPOINT_DIRECTORY = path.join(OUTPUT_DIRECTORY, "checkpoints");
const RAW_DIRECTORY = path.join(OUTPUT_DIRECTORY, "raw");

const ROLE_ENV_PREFIX: Record<string, string> = {
    intent: "RECOMMENDATION_INTENT",
    profile: "RECOMMENDATION_PROFILE",
    sales: "RECOMMENDATION_SALES",
    advisor: "RECOMMENDATION_ADVISOR",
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
        code: typeof record.code === "string" ? record.code : null,
        status: typeof record.status === "number" ? record.status : null,
        message: error instanceof Error ? error.message : "unknown error",
    };
}

function checkpointPath(order: number): string {
    return path.join(CHECKPOINT_DIRECTORY, `call-${String(order).padStart(3, "0")}.json`);
}

function configureCandidate(candidate: (typeof ROLE_MODEL_CANDIDATES)[number], role: string) {
    const prefix = ROLE_ENV_PREFIX[role];
    if (!prefix) throw new Error(`Unsupported runtime role: ${role}`);
    process.env[`${prefix}_PROVIDER`] = candidate.provider;
    process.env[`${prefix}_MODEL`] = candidate.model;
}

async function successEvidence(pool: Pool): Promise<Set<string>> {
    const result = await pool.query<{ model: string }>(
        `
        SELECT DISTINCT model
        FROM model_run_metrics
        WHERE status = 'success'
          AND model = ANY($1::text[])
        `,
        [ROLE_MODEL_CANDIDATES.filter((candidate) => candidate.provider !== "ollama").map((candidate) => candidate.model)]
    );
    return new Set(result.rows.map((row) => row.model));
}

async function buildAuthorizedGate(pool: Pool) {
    const installedLocalModels = execFileSync("ollama", ["list"], {
        encoding: "utf8",
    })
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.trim().split(/\s+/)[0])
        .filter(Boolean);
    const preflight = buildRoleEvaluationPreflight({
        hardLimitThb: Number(process.env.MODEL_RUN_HARD_LIMIT_THB),
        usdToThb: Number(process.env.MODEL_RUN_USD_TO_THB),
        exchangeRateVersion: process.env.MODEL_RUN_EXCHANGE_RATE_VERSION!,
        installedLocalModels,
    });
    const cloudSuccess = await successEvidence(pool);
    const ready = structuredClone(preflight);
    for (const model of ready.models) {
        if (model.provider !== "ollama" && cloudSuccess.has(model.model)) {
            model.status = "ready";
        }
    }
    ready.statusSummary = {
        ready: ready.models.filter((model) => model.status === "ready").length,
        deferredAccessCheck: ready.models.filter(
            (model) => model.status === "deferred_access_check"
        ).length,
        pricingMissing: ready.models.filter(
            (model) => model.status === "pricing_missing"
        ).length,
        localModelMissing: ready.models.filter(
            (model) => model.status === "local_model_missing"
        ).length,
    };
    const manifest = buildRoleEvaluationPilotManifest({
        hardLimitThb: Number(process.env.MODEL_RUN_HARD_LIMIT_THB),
        usdToThb: Number(process.env.MODEL_RUN_USD_TO_THB),
        exchangeRateVersion: process.env.MODEL_RUN_EXCHANGE_RATE_VERSION!,
        tokenEstimateByBaseCallId: buildPilotTokenEstimates(),
    });
    const gate = buildRoleEvaluationExecutionDryRun({
        preflight: ready,
        manifest,
    });
    if (!gate.authorized) {
        throw new Error(`Execution gate is not authorized: ${gate.blockers.join(", ")}`);
    }
    return { preflight: ready, manifest, gate };
}

async function latestMetric(pool: Pool, model: string) {
    const result = await pool.query<{
        run_id: string;
        input_tokens: string | null;
        output_tokens: string | null;
        estimated_cost_thb: string | null;
    }>(
        `
        SELECT run_id, input_tokens::text, output_tokens::text,
               estimated_cost_thb::text
        FROM model_run_metrics
        WHERE experiment_id = $1
          AND model = $2
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [EXPERIMENT_ID, model]
    );
    return result.rows[0] ?? null;
}

async function runCall(params: {
    order: number;
    executionCallId: string;
    candidate: (typeof ROLE_MODEL_CANDIDATES)[number];
    call: ReturnType<typeof buildRoleEvaluationCallPlan>[number];
    pool: Pool;
    sessionId: string;
}): Promise<RoleEvaluationCheckpoint> {
    const { order, executionCallId, candidate, call, pool, sessionId } = params;
    configureCandidate(candidate, call.runtimeRole);
    enterModelRunContext({ sessionId, experimentId: EXPERIMENT_ID });
    const prompt = buildRoleEvaluationPrompt(call);
    const startedAt = new Date().toISOString();
    const attempts = [] as RoleEvaluationCheckpoint["attempts"];
    let lastError: unknown = null;
    let finalResult: RoleEvaluationCheckpoint["result"] | null = null;

    for (let attempt = 1; attempt <= MAX_TECHNICAL_ATTEMPTS; attempt += 1) {
        const attemptStarted = Date.now();
        try {
            const model = createRecommendationChatModel(call.runtimeRole, {
                temperature: prompt.temperature,
                maxTokens: prompt.maxOutputTokens,
                timeoutMs: 120_000,
            });
            const response = await model.invoke(buildRoleEvaluationMessages(prompt));
            const output = textFromContent(response.content);
            const rawOutputRef = path.relative(
                process.cwd(),
                path.join(RAW_DIRECTORY, `call-${String(order).padStart(3, "0")}.txt`)
            );
            await writeFile(path.join(RAW_DIRECTORY, `call-${String(order).padStart(3, "0")}.txt`), `${output}\n`, "utf8");
            const completedAt = new Date().toISOString();
            attempts.push({
                attempt,
                status: "completed",
                errorCode: null,
                errorStatus: null,
            });
            const metric = await latestMetric(pool, candidate.model);
            finalResult = evaluateRoleOutput({
                call,
                provider: candidate.provider,
                model: candidate.model,
                runId: metric?.run_id ?? crypto.randomUUID(),
                startedAt,
                completedAt,
                latencyMs: Date.now() - attemptStarted,
                rawOutputRef,
                output,
            });
            if (metric) {
                finalResult = {
                    ...finalResult,
                    inputTokens: metric.input_tokens ? Number(metric.input_tokens) : null,
                    outputTokens: metric.output_tokens ? Number(metric.output_tokens) : null,
                    costThb: metric.estimated_cost_thb ? Number(metric.estimated_cost_thb) : null,
                };
            }
            break;
        } catch (error) {
            lastError = error;
            const shaped = safeFailure(error);
            attempts.push({
                attempt,
                status: isRetryableTechnicalFailure(error)
                    ? "transport_failure"
                    : "provider_failure",
                errorCode: shaped.code,
                errorStatus: shaped.status,
            });
            if (attempt >= MAX_TECHNICAL_ATTEMPTS || !isRetryableTechnicalFailure(error)) {
                finalResult = technicalResult({
                    call,
                    provider: candidate.provider,
                    model: candidate.model,
                    runId: (await latestMetric(pool, candidate.model))?.run_id ?? crypto.randomUUID(),
                    startedAt,
                    completedAt: new Date().toISOString(),
                    latencyMs: Date.now() - attemptStarted,
                    error,
                });
            }
        }
    }
    if (!finalResult) {
        finalResult = technicalResult({
            call,
            provider: candidate.provider,
            model: candidate.model,
            runId: crypto.randomUUID(),
            startedAt,
            completedAt: new Date().toISOString(),
            latencyMs: 0,
            error: lastError ?? new Error("unknown evaluation failure"),
        });
    }
    return {
        schemaVersion: ROLE_EVALUATION_RUNNER_VERSION,
        executionCallId,
        candidateId: candidate.candidateId,
        provider: candidate.provider,
        model: candidate.model,
        call,
        promptContract: {
            contractVersion: prompt.contractVersion,
            task: prompt.task,
            runtimeRole: prompt.runtimeRole,
            outputMode: prompt.outputMode,
            temperature: prompt.temperature,
            maxOutputTokens: prompt.maxOutputTokens,
        },
        attempts,
        result: finalResult,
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
    process.env.MODEL_RUN_METRICS_ENABLED = "true";
    process.env.MODEL_RUN_EXPERIMENT_ID = EXPERIMENT_ID;
    await mkdir(CHECKPOINT_DIRECTORY, { recursive: true });
    await mkdir(RAW_DIRECTORY, { recursive: true });
    const pool = new Pool({
        host: process.env.PG_HOST,
        port: Number(process.env.PG_PORT),
        user: process.env.PG_USER,
        password: process.env.PG_PASSWORD,
        database: process.env.PG_DATABASE,
        ssl: process.env.PG_SSL === "true" ? { rejectUnauthorized: false } : false,
        max: 2,
        connectionTimeoutMillis: 5000,
    });
    let sessionId: string | null = null;
    try {
        const gate = await buildAuthorizedGate(pool);
        await writeFile(
            path.join(OUTPUT_DIRECTORY, "execution-gate.json"),
            `${JSON.stringify({ ...gate, generatedAt: new Date().toISOString(), experimentId: EXPERIMENT_ID }, null, 2)}\n`,
            "utf8"
        );
        const session = await pool.query<{ id: string }>(
            `INSERT INTO chat_sessions (title, user_id) VALUES ($1, NULL) RETURNING id`,
            ["Role model comparison pilot"]
        );
        sessionId = session.rows[0].id;
        const schedule = gate.manifest.calls;
        const results: RoleEvaluationCheckpoint[] = [];
        let resumed = 0;
        for (const [index, scheduled] of schedule.entries()) {
            const existing = await readRoleEvaluationCheckpoint(checkpointPath(index + 1));
            if (existing) {
                results.push(existing);
                resumed += 1;
                continue;
            }
            const candidate = ROLE_MODEL_CANDIDATES.find(
                (item) => item.candidateId === scheduled.candidateId
            );
            if (!candidate) throw new Error(`Unknown candidate ${scheduled.candidateId}`);
            const call = buildRoleEvaluationCallPlan().find(
                (item) => item.callId === scheduled.callId
            );
            if (!call) throw new Error(`Unknown call ${scheduled.callId}`);
            const checkpoint = await runCall({
                order: index + 1,
                executionCallId: scheduled.executionCallId,
                candidate,
                call,
                pool,
                sessionId,
            });
            await writeRoleEvaluationCheckpoint(checkpointPath(index + 1), checkpoint);
            results.push(checkpoint);
            console.log(JSON.stringify({
                order: index + 1,
                candidateId: checkpoint.candidateId,
                model: checkpoint.model,
                itemId: checkpoint.result.itemId,
                finalDecision: checkpoint.result.finalDecision,
                technicalStatus: checkpoint.result.technicalStatus,
                attempts: checkpoint.attempts.length,
            }));
        }
        const metrics = await pool.query(
            `SELECT provider, model, role, count(*)::int AS calls,
                    count(*) FILTER (WHERE status = 'success')::int AS success,
                    count(*) FILTER (WHERE status <> 'success')::int AS failed,
                    COALESCE(sum(estimated_cost_thb), 0)::numeric AS total_thb
             FROM model_run_metrics
             WHERE experiment_id = $1
             GROUP BY provider, model, role
             ORDER BY provider, model, role`,
            [EXPERIMENT_ID]
        );
        const aggregate = {
            schemaVersion: `${ROLE_EVALUATION_RUNNER_VERSION}-aggregate`,
            experimentId: EXPERIMENT_ID,
            generatedAt: new Date().toISOString(),
            plannedCalls: schedule.length,
            resumedCalls: resumed,
            checkpointCount: results.length,
            finalDecisions: results.reduce<Record<string, number>>((counts, checkpoint) => {
                counts[checkpoint.result.finalDecision] = (counts[checkpoint.result.finalDecision] ?? 0) + 1;
                return counts;
            }, {}),
            technicalStatuses: results.reduce<Record<string, number>>((counts, checkpoint) => {
                counts[checkpoint.result.technicalStatus] = (counts[checkpoint.result.technicalStatus] ?? 0) + 1;
                return counts;
            }, {}),
            metrics: metrics.rows,
            providerCalls: metrics.rows.reduce((total, row) => total + Number(row.calls), 0),
        };
        await writeFile(path.join(OUTPUT_DIRECTORY, "aggregate.json"), `${JSON.stringify(aggregate, null, 2)}\n`, "utf8");
        console.log(JSON.stringify({ experimentId: EXPERIMENT_ID, plannedCalls: schedule.length, resumedCalls: resumed, checkpointCount: results.length, providerCalls: aggregate.providerCalls, outputDirectory: OUTPUT_DIRECTORY }));
    } finally {
        if (sessionId) await pool.query("DELETE FROM chat_sessions WHERE id = $1::uuid", [sessionId]);
        await pool.end();
    }
}

main().catch((error) => {
    console.error(JSON.stringify(safeFailure(error)));
    process.exitCode = 1;
});
