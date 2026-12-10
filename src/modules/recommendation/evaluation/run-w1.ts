import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Pool } from "pg";
import { enterModelRunContext } from "../model-run-context.ts";
import { classifyIntent, resolveChatIntent } from "../intent-router.ts";
import {
  runPhaseAPilotConversation,
  reEvaluatePhaseARunResult,
  type PhaseAPilotRunResult,
} from "./phase-a-pilot.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import {
  getW1ContextFixture,
  W1_CONTEXT_FIXTURE_VERSION,
  W1_CONTEXT_FIXTURES,
} from "./w1-context-fixtures.ts";
import { phaseAScenarioFixture } from "./phase-a-scenario-fixtures.ts";

const W1_EXPERIMENT_ID =
  process.env.W1_EXPERIMENT_ID?.trim() || "post-wp6-w1-understanding-v1";
const W1_PROTOCOL_VERSION = "w1-protocol-v1";
const W1_EVIDENCE_SCHEMA_VERSION = "w1-evidence-schema-v1";
const PROVIDER = "openai";
const MODEL = "gpt-5.6-luna";
const OPENING_CONTEXT =
  "บอกผมได้เลยครับว่ากำลังมองหารถแบบไหน — งบประมาณ ประเภทรถ ยี่ห้อที่ชอบ หรือสิ่งที่ไม่อยากได้ เดี๋ยวผมช่วยสรุปเงื่อนไขและหาตัวเลือกที่ใช่ให้ครับ";

type W1Mode = "dry-run" | "live";

function modeFromEnvironment(): W1Mode {
  const value = process.env.W1_MODE ?? "dry-run";
  if (value !== "dry-run" && value !== "live") {
    throw new Error("W1_MODE must be dry-run or live");
  }
  return value;
}

function buildManifest(mode: W1Mode) {
  const profiles = SYNTHETIC_PROFILE_DATASET.profiles;
  if (profiles.length !== 24) {
    throw new Error(`Expected 24 W1 profiles, found ${profiles.length}`);
  }

  return {
    schemaVersion: "post-wp6-w1-manifest-v1",
    experimentId: W1_EXPERIMENT_ID,
    protocolVersion: W1_PROTOCOL_VERSION,
    evidenceSchemaVersion: W1_EVIDENCE_SCHEMA_VERSION,
    contextFixtureVersion: W1_CONTEXT_FIXTURE_VERSION,
    mode,
    datasetVersion: SYNTHETIC_PROFILE_DATASET.datasetVersion,
    provider: PROVIDER,
    model: MODEL,
    cohort: profiles.map((profile, index) => ({
      order: index + 1,
      profileId: profile.id,
      group: profile.group,
      intentRc: "RC-01",
      requirementRc: "RC-02",
      status: "not_run",
    })),
    counts: {
      profiles: profiles.length,
      intentCases: profiles.length,
      requirementCases: profiles.length,
      totalCases: profiles.length * 2,
    },
    locks: {
      groundTruth: "RESEARCH_GROUND_TRUTH_REGISTRY-v1",
      intentPolicy: "INTENT_LABEL_DICTIONARY-v1",
      metrics: "W1_METRIC_EXCLUSION_SHEET.md",
      evidence: W1_EVIDENCE_SCHEMA_VERSION,
    },
    contextFixtures: W1_CONTEXT_FIXTURES.map((fixture) => ({
      profileId: fixture.profileId,
      expectedAction: fixture.expectedAction,
      availableMemory: fixture.availableMemory,
    })),
    providerCalled: false,
  };
}

function expectedIntent(profileId: string, turnIndex: number): string {
  if (profileId === "SP-R-04" && turnIndex === 0) return "reset";
  return "in_scope";
}

function intentContext(profileId: string, turnIndex: number): string | undefined {
  if (turnIndex === 0) return OPENING_CONTEXT;
  if (profileId === "SP-H-02" && turnIndex === 1) {
    return "ก่อนหน้านี้คุณระบุ Toyota sedan ไปทำงาน งบไม่เกิน 600,000 แล้วครับ ถ้ามีตัวเลขเพิ่มเติมหมายถึงงบหรือเลขไมล์ครับ";
  }
  return undefined;
}

async function runLive(outputDirectory: string) {
  const required = [
    "PG_HOST", "PG_PORT", "PG_USER", "PG_PASSWORD", "PG_DATABASE",
    "OPENAI_API_KEY", "MODEL_RUN_USD_TO_THB", "MODEL_RUN_EXCHANGE_RATE_VERSION",
  ];
  const missing = required.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) throw new Error(`Missing required environment: ${missing.join(", ")}`);

  process.env.MODEL_RUN_METRICS_ENABLED = "true";
  process.env.MODEL_RUN_EXPERIMENT_ID = W1_EXPERIMENT_ID;
  process.env.RECOMMENDATION_INTENT_PROVIDER = PROVIDER;
  process.env.RECOMMENDATION_INTENT_MODEL = MODEL;
  process.env.RECOMMENDATION_PROFILE_PROVIDER = PROVIDER;
  process.env.RECOMMENDATION_PROFILE_MODEL = MODEL;
  process.env.RECOMMENDATION_SALES_PROVIDER = PROVIDER;
  process.env.RECOMMENDATION_SALES_MODEL = MODEL;

  const checkpoints = path.join(outputDirectory, "checkpoints");
  await mkdir(checkpoints, { recursive: true });
  const results: unknown[] = [];
  const condition = { id: "openai-luna", provider: "openai", model: MODEL } as const;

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
  const session = await pool.query<{ id: string }>(
    `INSERT INTO chat_sessions (title, user_id) VALUES ($1, NULL) RETURNING id`,
    ["W1 joint testing"]
  );
  const sessionId = session.rows[0].id;
  enterModelRunContext({ sessionId, experimentId: W1_EXPERIMENT_ID });

  for (const profile of SYNTHETIC_PROFILE_DATASET.profiles) {
    const requirementPath = path.join(checkpoints, `${profile.id}__requirement.json`);
    let requirement: PhaseAPilotRunResult;
    const rerunAffected = process.env.W1_RERUN_AFFECTED === "true";
    const affectedProfiles = new Set(["SP-H-01", "SP-H-04", "SP-R-02", "SP-R-03", "SP-R-04"]);
    const shouldRerun = rerunAffected && affectedProfiles.has(profile.id);
    try {
      if (shouldRerun) throw new Error("rerun_affected_case");
      requirement = JSON.parse(await readFile(requirementPath, "utf8")) as PhaseAPilotRunResult;
    } catch {
      requirement = await runPhaseAPilotConversation({
        profileId: profile.id,
        condition,
        maxOutputTokens: 4000,
        timeoutMs: 120_000,
        initialUnderstanding: phaseAScenarioFixture(profile.id),
      });
      await writeFile(requirementPath, `${JSON.stringify(requirement, null, 2)}\n`, "utf8");
    }
    results.push({
      profileId: profile.id,
      caseType: "requirement",
      result: reEvaluatePhaseARunResult(requirement),
    });

    for (const [turnIndex, message] of profile.userMessages.entries()) {
      const intentPath = path.join(checkpoints, `${profile.id}__intent-${turnIndex + 1}.json`);
      let intentResult: unknown;
      try {
        if (process.env.W1_RERUN_AFFECTED === "true" && affectedProfiles.has(profile.id)) {
          throw new Error("rerun_affected_case");
        }
        intentResult = JSON.parse(await readFile(intentPath, "utf8"));
      } catch {
        const classifierObserved = await classifyIntent(
          message,
          intentContext(profile.id, turnIndex)
        );
        const contextFixture = getW1ContextFixture(profile.id);
        const observed = resolveChatIntent({
          classifiedIntent: classifierObserved,
          message,
          hasExistingRecommendationCycle: contextFixture !== null,
          hasPendingRestart: false,
        });
        intentResult = {
          schemaVersion: "w1-intent-case-v1",
          profileId: profile.id,
          turnIndex: turnIndex + 1,
          input: message,
          expected: expectedIntent(profile.id, turnIndex),
          classifierObserved,
          observed,
          status: observed === expectedIntent(profile.id, turnIndex) ? "supported" : "failed",
        };
        await writeFile(intentPath, `${JSON.stringify(intentResult, null, 2)}\n`, "utf8");
      }
      results.push({ profileId: profile.id, caseType: "intent", turnIndex: turnIndex + 1, result: intentResult });
    }
  }

  const report = {
    schemaVersion: "post-wp6-w1-report-v1",
    experimentId: W1_EXPERIMENT_ID,
    protocolVersion: W1_PROTOCOL_VERSION,
    evidenceSchemaVersion: W1_EVIDENCE_SCHEMA_VERSION,
    runtime: "local-supabase",
    provider: PROVIDER,
    model: MODEL,
    providerCalled: true,
    results,
  };
  await writeFile(path.join(outputDirectory, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await pool.end();
  console.log(JSON.stringify({ experimentId: W1_EXPERIMENT_ID, mode: "live", resultCount: results.length, outputDirectory }));
}

async function main() {
  const mode = modeFromEnvironment();
  if (mode === "live") {
    const outputDirectory = path.join(process.cwd(), "artifacts", "w1", W1_EXPERIMENT_ID);
    await mkdir(outputDirectory, { recursive: true });
    await runLive(outputDirectory);
    return;
  }

  const outputDirectory = path.join(
    process.cwd(),
    "artifacts",
    "w1",
    W1_EXPERIMENT_ID
  );
  await mkdir(outputDirectory, { recursive: true });
  const manifest = buildManifest(mode);
  const outputPath = path.join(outputDirectory, "manifest.json");
  await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    experimentId: W1_EXPERIMENT_ID,
    mode,
    profiles: manifest.counts.profiles,
    totalCases: manifest.counts.totalCases,
    providerCalled: manifest.providerCalled,
    outputPath,
  }));
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
