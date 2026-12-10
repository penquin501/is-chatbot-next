import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";

import { enterModelRunContext } from "../model-run-context.ts";
import {
    runPhaseAPilotConversation,
} from "./phase-a-pilot.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import { phaseAScenarioFixture } from "./phase-a-scenario-fixtures.ts";

const SOURCE_ARTIFACT_ID =
    process.env.W1_SOURCE_ARTIFACT_ID?.trim() ||
    "post-wp6-w1-understanding-v3-clarification";
const OUTPUT_ARTIFACT_ID =
    process.env.W1_RERUN_ARTIFACT_ID?.trim() ||
    "post-wp6-w1-understanding-v4-clarification-attribution";
const TARGET_PROFILE_IDS = new Set([
    "SP-C-01",
    "SP-A-03",
    "SP-A-04",
    "SP-H-03",
    "SP-R-02",
]);
const PROVIDER = "openai" as const;
const MODEL = "gpt-5.6-luna";

type W1Report = {
    schemaVersion: string;
    protocolVersion: string;
    evidenceSchemaVersion: string;
    provider: string;
    model: string;
    results: Array<{
        profileId: string;
        caseType: "requirement" | "intent";
        turnIndex?: number;
        result: unknown;
    }>;
};

function requiredEnvironment() {
    return [
        "PG_HOST",
        "PG_PORT",
        "PG_USER",
        "PG_PASSWORD",
        "PG_DATABASE",
        "OPENAI_API_KEY",
        "MODEL_RUN_USD_TO_THB",
        "MODEL_RUN_EXCHANGE_RATE_VERSION",
    ];
}

function sourceResult(
    source: W1Report,
    profileId: string,
    caseType: "requirement" | "intent"
) {
    return source.results.find(
        (item) => item.profileId === profileId && item.caseType === caseType
    );
}

async function main() {
    const missing = requiredEnvironment().filter(
        (name) => !process.env[name]?.trim()
    );
    if (missing.length > 0) {
        throw new Error(
            `Missing required environment: ${missing.join(", ")}`
        );
    }

    const sourcePath = path.join(
        process.cwd(),
        "artifacts",
        "w1",
        SOURCE_ARTIFACT_ID,
        "report.json"
    );
    const outputDirectory = path.join(
        process.cwd(),
        "artifacts",
        "w1",
        OUTPUT_ARTIFACT_ID
    );
    await mkdir(outputDirectory, { recursive: true });
    const source = JSON.parse(await readFile(sourcePath, "utf8")) as W1Report;

    process.env.MODEL_RUN_METRICS_ENABLED = "true";
    process.env.MODEL_RUN_EXPERIMENT_ID = OUTPUT_ARTIFACT_ID;
    process.env.RECOMMENDATION_PROFILE_PROVIDER = PROVIDER;
    process.env.RECOMMENDATION_PROFILE_MODEL = MODEL;
    process.env.RECOMMENDATION_SALES_PROVIDER = PROVIDER;
    process.env.RECOMMENDATION_SALES_MODEL = MODEL;

    const localDatabase = ["127.0.0.1", "localhost", "::1"].includes(
        process.env.PG_HOST!
    );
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
    const session = await pool.query<{ id: string }>(
        `INSERT INTO chat_sessions (title, user_id) VALUES ($1, NULL) RETURNING id`,
        ["W1 clarification rerun"]
    );
    enterModelRunContext({
        sessionId: session.rows[0].id,
        experimentId: OUTPUT_ARTIFACT_ID,
    });

    const results: W1Report["results"] = [];
    const rerunProfiles: string[] = [];
    try {
        for (const profile of SYNTHETIC_PROFILE_DATASET.profiles) {
            const existing = sourceResult(source, profile.id, "requirement");
            if (!existing) {
                throw new Error(`Missing source requirement: ${profile.id}`);
            }

            if (TARGET_PROFILE_IDS.has(profile.id)) {
                const result = await runPhaseAPilotConversation({
                    profileId: profile.id,
                    condition: {
                        id: "openai-luna",
                        provider: PROVIDER,
                        model: MODEL,
                    },
                    maxOutputTokens: 4000,
                    timeoutMs: 120_000,
                    initialUnderstanding: phaseAScenarioFixture(profile.id),
                });
                results.push({
                    profileId: profile.id,
                    caseType: "requirement",
                    result,
                });
                rerunProfiles.push(profile.id);
            } else {
                results.push(existing);
            }

            const intent = sourceResult(source, profile.id, "intent");
            if (!intent) {
                throw new Error(`Missing source intent: ${profile.id}`);
            }
            results.push(intent);
        }
    } finally {
        await pool.end();
    }

    const report = {
        schemaVersion: "post-wp6-w1-targeted-rerun-v1",
        experimentId: OUTPUT_ARTIFACT_ID,
        sourceArtifactId: SOURCE_ARTIFACT_ID,
        protocolVersion: source.protocolVersion,
        evidenceSchemaVersion: source.evidenceSchemaVersion,
        runtime: "local-supabase",
        provider: PROVIDER,
        model: MODEL,
        providerCalled: true,
        providerRerunScope: "requirement_only",
        providerRerunProfiles: rerunProfiles,
        providerRerunCaseCount: rerunProfiles.length,
        clarificationRawResponseStored: true,
        clarificationAttribution: results
            .filter(
                (item) =>
                    item.caseType === "requirement" &&
                    TARGET_PROFILE_IDS.has(item.profileId)
            )
            .flatMap((item) => {
                const result = item.result as {
                    clarificationEvidence?: Array<{
                        rawTargetSupported: boolean;
                        fallbackApplied: boolean;
                    }>;
                };
                return result.clarificationEvidence ?? [];
            })
            .reduce(
                (summary, evidence) => ({
                    questions: summary.questions + 1,
                    rawTargetSupported:
                        summary.rawTargetSupported +
                        (evidence.rawTargetSupported ? 1 : 0),
                    fallbackApplied:
                        summary.fallbackApplied +
                        (evidence.fallbackApplied ? 1 : 0),
                }),
                {
                    questions: 0,
                    rawTargetSupported: 0,
                    fallbackApplied: 0,
                }
            ),
        results,
    };
    const outputPath = path.join(outputDirectory, "report.json");
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(
        JSON.stringify({
            experimentId: OUTPUT_ARTIFACT_ID,
            sourceArtifactId: SOURCE_ARTIFACT_ID,
            provider: PROVIDER,
            model: MODEL,
            providerRerunProfiles: rerunProfiles,
            resultCount: results.length,
            outputPath,
        })
    );
}

void main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
