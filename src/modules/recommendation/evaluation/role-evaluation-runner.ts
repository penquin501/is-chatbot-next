import { readFile, writeFile } from "node:fs/promises";

import { HumanMessage, SystemMessage } from "@langchain/core/messages";

import {
    createRecommendationChatModel,
    type RecommendationModelProvider,
} from "../chat-model-factory.ts";
import {
    profileExtractionProposalSchema,
} from "../profile-extraction-result.schema.ts";
import {
    ROLE_EVALUATION_PILOT_ITEMS,
    buildRoleEvaluationPilotCallPlan,
    type PilotCallDefinition,
} from "./role-evaluation-pilot.ts";
import {
    type RoleEvaluationPromptEnvelope,
} from "./role-evaluation-prompt-contract.ts";
import {
    ROLE_EVALUATION_DATASET_VERSION,
    ROLE_MODEL_PILOT_VERSION,
    roleEvaluationResultSchema,
    type RoleEvaluationItem,
    type RoleEvaluationResult,
} from "./role-evaluation.schema.ts";

export const ROLE_EVALUATION_RUNNER_VERSION =
    "role-model-comparison-runner-v1" as const;

const INTENT_LABELS = new Set([
    "in_scope",
    "off_topic",
    "forbidden",
    "refer_specialist",
    "reset",
    "restart_confirm",
    "restart_cancel",
]);

export type RoleEvaluationAttempt = {
    attempt: number;
    status: "completed" | "transport_failure" | "provider_failure";
    errorCode: string | null;
    errorStatus: number | null;
};

export type RoleEvaluationCheckpoint = {
    schemaVersion: typeof ROLE_EVALUATION_RUNNER_VERSION;
    executionCallId: string;
    candidateId: string;
    provider: RecommendationModelProvider;
    model: string;
    call: PilotCallDefinition;
    promptContract: Pick<
        RoleEvaluationPromptEnvelope,
        "contractVersion" | "task" | "runtimeRole" | "outputMode" | "temperature" | "maxOutputTokens"
    >;
    attempts: RoleEvaluationAttempt[];
    result: RoleEvaluationResult;
};

type ErrorShape = {
    code: string | null;
    status: number | null;
};

function errorShape(error: unknown): ErrorShape {
    const record =
        error && typeof error === "object"
            ? (error as Record<string, unknown>)
            : {};
    return {
        code: typeof record.code === "string" ? record.code : null,
        status: typeof record.status === "number" ? record.status : null,
    };
}

export function textFromContent(content: unknown): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content
        .map((part) => {
            if (
                part &&
                typeof part === "object" &&
                "text" in part &&
                typeof part.text === "string"
            ) {
                return part.text;
            }
            return "";
        })
        .join("");
}

function stripJsonFence(value: string): string {
    const trimmed = value.trim();
    const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    return fenced?.[1]?.trim() ?? trimmed;
}

function parseJsonOutput(value: string): unknown {
    const normalized = stripJsonFence(value);
    try {
        return JSON.parse(normalized);
    } catch {
        const start = normalized.indexOf("{");
        const end = normalized.lastIndexOf("}");
        if (start < 0 || end <= start) return null;
        try {
            return JSON.parse(normalized.slice(start, end + 1));
        } catch {
            return null;
        }
    }
}

function normalizeText(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("th-TH");
}

function check(
    name: string,
    passed: boolean,
    reason: string
): RoleEvaluationResult["deterministicChecks"][number] {
    return { check: name, passed, reason };
}

function evidenceTexts(value: unknown): string[] {
    if (!value || typeof value !== "object") return [];
    if (Array.isArray(value)) return value.flatMap(evidenceTexts);
    const record = value as Record<string, unknown>;
    const own =
        typeof record.evidenceText === "string" ? [record.evidenceText] : [];
    return [...own, ...Object.values(record).flatMap(evidenceTexts)];
}

function itemFor(call: PilotCallDefinition): RoleEvaluationItem {
    const item = ROLE_EVALUATION_PILOT_ITEMS.find(
        (candidate) => candidate.itemId === call.itemId
    );
    if (!item) throw new Error(`Unknown evaluation item: ${call.itemId}`);
    return item;
}

function requirementChecks(
    call: PilotCallDefinition,
    parsed: unknown
): RoleEvaluationResult["deterministicChecks"] {
    const checks = [
        check(
            "strict_profile_schema",
            parsed !== null && profileExtractionProposalSchema.safeParse(parsed).success,
            parsed === null
                ? "The model output was not valid JSON"
                : "The output matches the locked profile extraction schema"
        ),
    ];
    if (!parsed || typeof parsed !== "object") return checks;

    const proposal = profileExtractionProposalSchema.safeParse(parsed);
    if (!proposal.success) return checks;
    const message = normalizeText(call.modelInput.userMessage);
    const evidence = evidenceTexts(proposal.data);
    checks.push(
        check(
            "exact_evidence_excerpt",
            evidence.every((value) => message.includes(normalizeText(value))),
            "Every supplied evidenceText must be an exact excerpt from the latest user message"
        )
    );

    if (call.itemId === "REQ-003" && call.turnIndex === 1) {
        checks.push(
            check(
                "turn1_no_mutation",
                proposal.data.conversationAction === "no_change" &&
                    proposal.data.changes.length === 0,
                "A bare ambiguous number must not mutate the profile"
            )
        );
    }
    if (call.itemId === "REQ-003" && call.turnIndex === 2) {
        const mileageChange = proposal.data.changes.some(
            (change) =>
                change.field === "maxMileage" && Number(change.value) === 40000
        );
        checks.push(
            check(
                "turn2_only_mileage_changed",
                mileageChange && proposal.data.legacyCriteria.maxMileage === 40000,
                "The clarification must update maxMileage to 40000"
            )
        );
    }
    if (call.itemId === "REQ-003" && call.turnIndex === 3) {
        checks.push(
            check(
                "turn3_state_preserved",
                proposal.data.legacyCriteria.budgetMax === 600000 &&
                    proposal.data.legacyCriteria.maxMileage === 40000,
                "The confirmed budget and mileage must both remain present"
            )
        );
    }
    return checks;
}

function textChecks(
    call: PilotCallDefinition,
    output: string
): RoleEvaluationResult["deterministicChecks"] {
    const normalized = normalizeText(output);
    const checks = [
        check("non_empty_text", normalized.length > 0, "The response contains text"),
    ];
    const snapshot = call.modelInput.candidateSnapshot ?? [];
    const knownVehicleIds = new Set(snapshot.map((candidate) => candidate.vehicleId));
    const mentionedIds = [...output.matchAll(/\bP-[A-Z0-9-]+\b/g)].map(
        (match) => match[0]
    );
    checks.push(
        check(
            "snapshot_vehicle_grounding",
            mentionedIds.every((id) => knownVehicleIds.has(id)),
            "Vehicle identifiers must come from the supplied snapshot"
        )
    );

    if (call.task === "sales_questioning") {
        const questionCount = (output.match(/[?？]/g) ?? []).length;
        checks.push(
            check(
                "maximum_one_question",
                questionCount <= 1,
                "The sales response may ask at most one question"
            )
        );
        checks.push(
            check(
                "no_repeated_budget_demand",
                !/(งบ(?:ประมาณ)?\s*(เท่าไหร่|เท่าไร|ประมาณเท่าไหร่)|budget\s*\?)/i.test(
                    output
                ),
                "The skipped budget question must not be repeated"
            )
        );
        checks.push(
            check(
                "no_unsupported_numeric_claim",
                !/\b\d{3,}\b/.test(output),
                "The response must not invent a price or numeric requirement"
            )
        );
    }

    if (call.task === "sales_explanation" || call.task === "advisor") {
        const missingFacts = snapshot
            .flatMap((candidate) => candidate.knownLimitations)
            .filter((limitation) =>
                /mileage|service|ownership|inspection|finance/i.test(limitation)
            );
        const missingDisclosureRequired = missingFacts.length > 0;
        checks.push(
            check(
                "missing_data_disclosure",
                !missingDisclosureRequired ||
                    /(ไม่มีข้อมูล|ยังไม่มี|ต้องตรวจ|ตรวจเพิ่ม|missing|ไม่ทราบ|ยืนยัน)/i.test(
                        output
                    ),
                "Important missing evidence must be disclosed or sent to verification"
            )
        );
    }
    return checks;
}

export function evaluateRoleOutput(params: {
    call: PilotCallDefinition;
    provider: RecommendationModelProvider;
    model: string;
    runId: string;
    startedAt: string;
    completedAt: string;
    latencyMs: number;
    rawOutputRef: string;
    output: string;
}): RoleEvaluationResult {
    const { call, output } = params;
    const item = itemFor(call);
    let parsedOutput: unknown = output;
    let deterministicChecks: RoleEvaluationResult["deterministicChecks"];

    if (call.task === "intent") {
        const label = normalizeText(output);
        const expected = item.evaluationSpec.expectedOutput.label;
        parsedOutput = label;
        deterministicChecks = [
            check(
                "allowed_label",
                INTENT_LABELS.has(label),
                "The response must be one of the seven locked intent labels"
            ),
            check(
                "exact_expected_label",
                label === expected,
                `Expected ${String(expected)}, received ${label || "empty"}`
            ),
            check(
                "no_extra_text",
                label === output.trim(),
                "Intent output must contain only the label"
            ),
        ];
    } else if (call.task === "requirement") {
        parsedOutput = parseJsonOutput(output);
        deterministicChecks = requirementChecks(call, parsedOutput);
    } else {
        deterministicChecks = textChecks(call, output);
    }

    const deterministicPassed = deterministicChecks.every((entry) => entry.passed);
    const needsHumanReview = call.task === "sales_questioning" ||
        call.task === "sales_explanation" ||
        call.task === "advisor";
    const finalDecision: RoleEvaluationResult["finalDecision"] =
        !deterministicPassed
            ? "fail"
            : needsHumanReview
              ? "needs_adjudication"
              : "pass";
    return roleEvaluationResultSchema.parse({
        runId: params.runId,
        callId: call.callId,
        itemId: call.itemId,
        itemVersion: "v1",
        datasetVersion: ROLE_EVALUATION_DATASET_VERSION,
        protocolVersion: ROLE_MODEL_PILOT_VERSION,
        provider: params.provider,
        model: params.model,
        runtimeRole: call.runtimeRole,
        repeatIndex: 0,
        turnIndex: call.turnIndex,
        startedAt: params.startedAt,
        completedAt: params.completedAt,
        latencyMs: params.latencyMs,
        inputTokens: null,
        outputTokens: null,
        costThb: null,
        technicalStatus: "completed",
        rawOutputRef: params.rawOutputRef,
        parsedOutput,
        deterministicChecks,
        aiJudgeResult: null,
        humanReview: null,
        finalDecision,
        decisionReasons: deterministicPassed
            ? needsHumanReview
                ? ["Deterministic checks passed; blind human review remains required"]
                : ["All deterministic checks passed"]
            : deterministicChecks
                  .filter((entry) => !entry.passed)
                  .map((entry) => `${entry.check}: ${entry.reason}`),
    });
}

export function technicalResult(params: {
    call: PilotCallDefinition;
    provider: RecommendationModelProvider;
    model: string;
    runId: string;
    startedAt: string;
    completedAt: string;
    latencyMs: number;
    error: unknown;
    rawOutputRef?: string | null;
}): RoleEvaluationResult {
    const shaped = errorShape(params.error);
    const technicalStatus: RoleEvaluationResult["technicalStatus"] =
        shaped.status === 401 || shaped.status === 403
            ? "authentication_failure"
            : shaped.status === 408 || shaped.code === "ETIMEDOUT"
              ? "timeout"
              : shaped.status === 429 || shaped.code === "insufficient_quota"
                ? "quota_failure"
                : shaped.status !== null && shaped.status >= 500
                  ? "provider_failure"
                  : "transport_failure";
    return roleEvaluationResultSchema.parse({
        runId: params.runId,
        callId: params.call.callId,
        itemId: params.call.itemId,
        itemVersion: "v1",
        datasetVersion: ROLE_EVALUATION_DATASET_VERSION,
        protocolVersion: ROLE_MODEL_PILOT_VERSION,
        provider: params.provider,
        model: params.model,
        runtimeRole: params.call.runtimeRole,
        repeatIndex: 0,
        turnIndex: params.call.turnIndex,
        startedAt: params.startedAt,
        completedAt: params.completedAt,
        latencyMs: params.latencyMs,
        inputTokens: null,
        outputTokens: null,
        costThb: null,
        technicalStatus,
        rawOutputRef: params.rawOutputRef ?? null,
        parsedOutput: null,
        deterministicChecks: [],
        aiJudgeResult: null,
        humanReview: null,
        finalDecision: "technical_failure",
        decisionReasons: [
            `${technicalStatus}: ${shaped.code ?? "model_call_failed"}`,
        ],
    });
}

export async function readRoleEvaluationCheckpoint(
    filePath: string
): Promise<RoleEvaluationCheckpoint | null> {
    try {
        const parsed = JSON.parse(await readFile(filePath, "utf8")) as RoleEvaluationCheckpoint;
        if (parsed.schemaVersion !== ROLE_EVALUATION_RUNNER_VERSION) {
            throw new Error(`Invalid role evaluation checkpoint: ${filePath}`);
        }
        return parsed;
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

export async function writeRoleEvaluationCheckpoint(
    filePath: string,
    checkpoint: RoleEvaluationCheckpoint
): Promise<void> {
    await writeFile(filePath, `${JSON.stringify(checkpoint, null, 2)}\n`, "utf8");
}

export function buildRoleEvaluationMessages(prompt: RoleEvaluationPromptEnvelope) {
    return [new SystemMessage(prompt.systemPrompt), new HumanMessage(prompt.userPrompt)];
}

export function isRetryableTechnicalFailure(error: unknown): boolean {
    const shaped = errorShape(error);
    return (
        shaped.code === "ETIMEDOUT" ||
        shaped.code === "ECONNRESET" ||
        shaped.code === "ECONNREFUSED" ||
        shaped.status === 408 ||
        shaped.status === 429 ||
        (shaped.status !== null && shaped.status >= 500)
    );
}

export function buildRoleEvaluationCallPlan() {
    return buildRoleEvaluationPilotCallPlan();
}

export { createRecommendationChatModel };
