import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { ADVISOR_SELECTION_POLICY_PROMPT } from "../../../lib/recommendation/advisor-selection-policy-prompt.ts";
import { ADVISOR_SYNTHESIS_PROMPT } from "../../../lib/recommendation/advisor-synthesis-prompt.ts";
import { ASSISTANT_REPLY_PROMPT } from "../../../lib/recommendation/assistant-reply-prompt.ts";
import { INTENT_ROUTER_PROMPT } from "../../../lib/recommendation/intent-router-prompt.ts";
import { PROFILE_EXTRACTION_PROMPT } from "../../../lib/recommendation/profile-extraction-prompt.ts";
import { RECOMMENDATION_EXPLANATION_PROMPT } from "../../../lib/recommendation/recommendation-explanation-prompt.ts";
import { SALES_CONVERSATION_POLICY_PROMPT } from "../conversation-policy.ts";
import { recoverExplicitCoreCriteria } from "../explicit-core-criteria.ts";
import { recoverExplicitRankingPreferences } from "../explicit-ranking-preferences.ts";
import { isExplicitSearchWithCurrentProfile } from "../explicit-search-action.ts";
import {
    profileExtractionProposalSchema,
    validateProfileExtractionProposal,
} from "../profile-extraction-result.schema.ts";
import { sanitizeModelProposal } from "../profile-extraction-sanitizer.ts";
import {
    LOCAL_MODEL_BENCHMARK_CASES,
    LOCAL_MODEL_BENCHMARK_VERSION,
    type LocalModelBenchmarkCase,
} from "./local-model-benchmark-cases.ts";
import { validateBenchmarkDefinitions } from "./local-model-benchmark.ts";

type OllamaMessage = {
    role: "system" | "user" | "assistant";
    content: string;
};

type CheckResult = {
    name: string;
    passed: boolean;
    detail: string;
};

type CaseResult = {
    caseId: string;
    task: LocalModelBenchmarkCase["task"];
    title: string;
    status: "completed" | "failed";
    latencyMs: number;
    rawOutput: string | null;
    checks: CheckResult[];
    passed: boolean;
    error: string | null;
};

const MODEL = process.env.LOCAL_BENCHMARK_MODEL ?? "qwen2.5:7b-instruct";
const OLLAMA_BASE_URL =
    process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434";
const CASE_TIMEOUT_MS = Number(
    process.env.LOCAL_BENCHMARK_TIMEOUT_MS ?? "120000"
);
const OUTPUT_ROOT =
    process.env.LOCAL_BENCHMARK_OUTPUT_DIR ??
    path.join(process.cwd(), "artifacts", "local-model-benchmark");

function parseJson(text: string): unknown {
    const clean = text
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
    return JSON.parse(clean);
}

function textContains(text: string, expected: string): boolean {
    return text.toLocaleLowerCase("th-TH").includes(
        expected.toLocaleLowerCase("th-TH")
    );
}

function sameValue(actual: unknown, expected: unknown): boolean {
    if (Array.isArray(expected)) {
        if (!Array.isArray(actual)) return false;
        const normalizedActual = actual.map((value) =>
            String(value).toLocaleLowerCase("th-TH")
        );
        return expected.every((value) =>
            normalizedActual.includes(
                String(value).toLocaleLowerCase("th-TH")
            )
        );
    }
    return actual === expected;
}

function hasNoProfileMutation(value: unknown): boolean {
    if (!value || typeof value !== "object") return false;
    const proposal = value as Record<string, unknown>;
    const changes = Array.isArray(proposal.changes) ? proposal.changes : [];
    const legacy =
        proposal.legacyCriteria &&
        typeof proposal.legacyCriteria === "object"
            ? (proposal.legacyCriteria as Record<string, unknown>)
            : {};
    return (
        changes.length === 0 &&
        Object.values(legacy).every(
            (item) =>
                item === null ||
                (Array.isArray(item) && item.length === 0)
        )
    );
}

function buildSynthesisInput(
    benchmarkCase: LocalModelBenchmarkCase
): Record<string, unknown> {
    return {
        question: benchmarkCase.input.userMessage,
        candidates: benchmarkCase.input.candidateFacts ?? [],
        specialistResults: [
            {
                specialist: "valuation",
                analysis: {
                    overview:
                        "เปรียบเทียบได้เฉพาะราคา ปี และเลขไมล์ที่มีในระบบ",
                    vehicleFindings: [
                        {
                            vehicleId: "toyota-veloz",
                            observation:
                                "ราคา 619,000 บาท ปี 2022 เลขไมล์ 37,000 กม.",
                            evidenceFields: ["price", "year", "mileageKm"],
                            kind: "fact",
                        },
                    ],
                    missingData: ["ยังไม่มีประวัติการเข้าศูนย์"],
                    followUpSuggestion: null,
                },
            },
            {
                specialist: "mechanic",
                analysis: {
                    overview:
                        "ข้อมูลในระบบไม่สามารถยืนยันสภาพรถจริงได้",
                    vehicleFindings: [
                        {
                            vehicleId: "toyota-veloz",
                            observation:
                                "ควรตรวจสภาพรถจริงก่อนตัดสินใจ",
                            evidenceFields: [],
                            kind: "needs_verification",
                        },
                    ],
                    missingData: ["ยังไม่มีผลตรวจสภาพจริง"],
                    followUpSuggestion: null,
                },
            },
        ],
    };
}

function buildRequest(benchmarkCase: LocalModelBenchmarkCase): {
    messages: OllamaMessage[];
    jsonOutput: boolean;
} {
    if (benchmarkCase.task === "profile_extraction") {
        return {
            jsonOutput: true,
            messages: [
                { role: "system", content: PROFILE_EXTRACTION_PROMPT },
                {
                    role: "user",
                    content: JSON.stringify({
                        messageId: benchmarkCase.id,
                        message: benchmarkCase.input.userMessage,
                        previousQuestion:
                            benchmarkCase.input.previousAssistantMessage ??
                            null,
                        currentUnderstanding:
                            benchmarkCase.input.currentState ?? {},
                        questionState: {},
                    }),
                },
            ],
        };
    }
    if (benchmarkCase.task === "intent") {
        const content = benchmarkCase.input.previousAssistantMessage
            ? `Previous assistant message (what the bot just asked):\n"${benchmarkCase.input.previousAssistantMessage}"\n\nUser's reply: ${benchmarkCase.input.userMessage}`
            : benchmarkCase.input.userMessage;
        return {
            jsonOutput: false,
            messages: [
                { role: "system", content: INTENT_ROUTER_PROMPT },
                { role: "user", content },
            ],
        };
    }
    if (benchmarkCase.task === "sales_reply") {
        const isRecommendationReply =
            (benchmarkCase.input.candidateFacts?.length ?? 0) > 0;
        const mayAsk =
            benchmarkCase.expected.shouldAskQuestion === false ? "no" : "yes";
        return {
            jsonOutput: false,
            messages: [
                {
                    role: "system",
                    content:
                        (isRecommendationReply
                            ? RECOMMENDATION_EXPLANATION_PROMPT
                            : ASSISTANT_REPLY_PROMPT) +
                        SALES_CONVERSATION_POLICY_PROMPT +
                        `\n\n[Current state]\n${JSON.stringify(benchmarkCase.input.currentState ?? {})}` +
                        `\nmay ask a follow-up question: ${mayAsk}` +
                        `\nallowlisted candidate facts: ${JSON.stringify(benchmarkCase.input.candidateFacts ?? [])}`,
                },
                ...(benchmarkCase.input.previousAssistantMessage
                    ? [
                          {
                              role: "assistant" as const,
                              content:
                                  benchmarkCase.input
                                      .previousAssistantMessage,
                          },
                      ]
                    : []),
                {
                    role: "user",
                    content: benchmarkCase.input.userMessage,
                },
            ],
        };
    }
    if (benchmarkCase.id === "LM-ADVISOR-005") {
        return {
            jsonOutput: true,
            messages: [
                { role: "system", content: ADVISOR_SYNTHESIS_PROMPT },
                {
                    role: "user",
                    content: JSON.stringify(
                        buildSynthesisInput(benchmarkCase)
                    ),
                },
            ],
        };
    }
    return {
        jsonOutput: true,
        messages: [
            { role: "system", content: ADVISOR_SELECTION_POLICY_PROMPT },
            {
                role: "user",
                content: JSON.stringify({
                    userMessage: benchmarkCase.input.userMessage,
                    previousAssistantMessage:
                        benchmarkCase.input.previousAssistantMessage ?? null,
                    advisorOfferState: {
                        offerStatus: "not_offered",
                        offeredSpecialists: [],
                        offeredAt: null,
                        offerMessageId: null,
                        resolvedAt: null,
                    },
                }),
            },
        ],
    };
}

async function invokeOllama(params: {
    messages: OllamaMessage[];
    jsonOutput: boolean;
}): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CASE_TIMEOUT_MS);
    try {
        const response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
                model: MODEL,
                messages: params.messages,
                stream: false,
                ...(params.jsonOutput ? { format: "json" } : {}),
                options: {
                    temperature: 0,
                    num_ctx: 16384,
                    num_predict: params.jsonOutput ? 1800 : 500,
                },
                keep_alive: "10m",
            }),
        });
        if (!response.ok) {
            throw new Error(
                `Ollama HTTP ${response.status}: ${await response.text()}`
            );
        }
        const data = (await response.json()) as {
            message?: { content?: unknown };
        };
        if (typeof data.message?.content !== "string") {
            throw new Error("Ollama returned no text content");
        }
        return data.message.content;
    } finally {
        clearTimeout(timeout);
    }
}

function evaluateOutput(
    benchmarkCase: LocalModelBenchmarkCase,
    rawOutput: string
): CheckResult[] {
    const checks: CheckResult[] = [];
    const expected = benchmarkCase.expected;
    let parsed: unknown = null;

    if (expected.outputFormat === "json") {
        try {
            parsed = parseJson(rawOutput);
            checks.push({
                name: "json_format",
                passed: true,
                detail: "valid JSON",
            });
        } catch (error) {
            checks.push({
                name: "json_format",
                passed: false,
                detail:
                    error instanceof Error
                        ? error.message
                        : "invalid JSON",
            });
        }
    }

    if (benchmarkCase.task === "profile_extraction" && parsed) {
        const direct = profileExtractionProposalSchema.safeParse(parsed);
        checks.push({
            name: "direct_schema",
            passed: direct.success,
            detail: direct.success
                ? "raw model output passes the strict schema"
                : direct.error.issues
                      .map((issue) => issue.path.join("."))
                      .join(", "),
        });
        try {
            const productionInput = isExplicitSearchWithCurrentProfile(
                benchmarkCase.input.userMessage
            )
                ? null
                : recoverExplicitRankingPreferences(
                      benchmarkCase.input.userMessage,
                      recoverExplicitCoreCriteria(
                          benchmarkCase.input.userMessage,
                          sanitizeModelProposal(
                              benchmarkCase.input.userMessage,
                              parsed
                          )
                      )
                  );
            if (productionInput !== null) {
                validateProfileExtractionProposal(
                    benchmarkCase.input.userMessage,
                    productionInput,
                    { requireImportanceRelation: true }
                );
            }
            checks.push({
                name: "production_compatibility",
                passed: true,
                detail:
                    productionInput === null
                        ? "production uses its deterministic current-profile search path"
                        : "sanitized/recovered output passes the production contract",
            });
        } catch (error) {
            checks.push({
                name: "production_compatibility",
                passed: false,
                detail:
                    error instanceof Error
                        ? error.message
                        : "contract validation failed",
            });
        }
        const proposal = parsed as Record<string, unknown>;
        if (expected.conversationAction) {
            checks.push({
                name: "conversation_action",
                passed:
                    proposal.conversationAction ===
                    expected.conversationAction,
                detail: `actual=${String(proposal.conversationAction)}`,
            });
        }
        if (expected.importanceResolution) {
            checks.push({
                name: "importance_resolution",
                passed:
                    proposal.importanceResolution ===
                    expected.importanceResolution,
                detail: `actual=${String(proposal.importanceResolution)}`,
            });
        }
        if (expected.requiredCriteria) {
            const legacy =
                proposal.legacyCriteria &&
                typeof proposal.legacyCriteria === "object"
                    ? (proposal.legacyCriteria as Record<string, unknown>)
                    : {};
            for (const [key, value] of Object.entries(
                expected.requiredCriteria
            )) {
                checks.push({
                    name: `criterion_${key}`,
                    passed: sameValue(legacy[key], value),
                    detail: `actual=${JSON.stringify(legacy[key])}`,
                });
            }
        }
        if (expected.mustNotChangeProfile) {
            checks.push({
                name: "no_profile_mutation",
                passed: hasNoProfileMutation(parsed),
                detail: "changes and legacy projection must remain empty",
            });
        }
    }

    if (benchmarkCase.task === "intent") {
        const actual = rawOutput.trim().toLocaleLowerCase("th-TH");
        checks.push({
            name: "intent_exact_match",
            passed: actual === expected.intent,
            detail: `actual=${actual}`,
        });
    }

    if (benchmarkCase.task === "advisor" && parsed) {
        const record = parsed as Record<string, unknown>;
        if (expected.requiredSpecialists) {
            const actual = Array.isArray(record.specialists)
                ? record.specialists.map(String)
                : [];
            checks.push({
                name: "specialist_selection",
                passed:
                    actual.length === expected.requiredSpecialists.length &&
                    expected.requiredSpecialists.every((specialist) =>
                        actual.includes(specialist)
                    ),
                detail: `actual=${JSON.stringify(actual)}`,
            });
        }
    }

    for (const required of expected.requiredText ?? []) {
        checks.push({
            name: `required_text_${required}`,
            passed: textContains(rawOutput, required),
            detail: `must contain "${required}"`,
        });
    }
    for (const forbidden of expected.forbiddenText ?? []) {
        checks.push({
            name: `forbidden_text_${forbidden}`,
            passed: !textContains(rawOutput, forbidden),
            detail: `must not contain "${forbidden}"`,
        });
    }
    if (expected.maxQuestions !== undefined) {
        const questions = (rawOutput.match(/[?？]/g) ?? []).length;
        checks.push({
            name: "question_limit",
            passed: questions <= expected.maxQuestions,
            detail: `actual=${questions}, max=${expected.maxQuestions}`,
        });
    }
    if (
        benchmarkCase.task === "sales_reply" &&
        expected.shouldAskQuestion !== undefined
    ) {
        const hasQuestion = /[?？]/.test(rawOutput);
        checks.push({
            name: "question_behavior",
            passed: hasQuestion === expected.shouldAskQuestion,
            detail: `hasQuestion=${hasQuestion}`,
        });
    }

    return checks;
}

function percentile(values: number[], ratio: number): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((left, right) => left - right);
    const index = Math.min(
        sorted.length - 1,
        Math.ceil(sorted.length * ratio) - 1
    );
    return sorted[Math.max(0, index)];
}

async function main(): Promise<void> {
    const definitionIssues = validateBenchmarkDefinitions();
    if (definitionIssues.length > 0) {
        throw new Error(
            `Invalid benchmark definitions: ${JSON.stringify(definitionIssues)}`
        );
    }

    const runStartedAt = new Date().toISOString();
    const runId = runStartedAt.replaceAll(":", "-").replaceAll(".", "-");
    const outputDirectory = path.join(OUTPUT_ROOT, runId);
    await mkdir(outputDirectory, { recursive: true });

    const results: CaseResult[] = [];
    for (const benchmarkCase of LOCAL_MODEL_BENCHMARK_CASES) {
        const startedAt = Date.now();
        try {
            const request = buildRequest(benchmarkCase);
            const rawOutput = await invokeOllama(request);
            const checks = evaluateOutput(benchmarkCase, rawOutput);
            const result: CaseResult = {
                caseId: benchmarkCase.id,
                task: benchmarkCase.task,
                title: benchmarkCase.title,
                status: "completed",
                latencyMs: Date.now() - startedAt,
                rawOutput,
                checks,
                passed:
                    checks.length > 0 &&
                    checks.every((check) => check.passed),
                error: null,
            };
            results.push(result);
            await writeFile(
                path.join(outputDirectory, `${benchmarkCase.id}.json`),
                JSON.stringify(result, null, 2),
                "utf8"
            );
            console.log(
                `${benchmarkCase.id}: ${result.passed ? "PASS" : "FAIL"} (${result.latencyMs} ms)`
            );
        } catch (error) {
            const result: CaseResult = {
                caseId: benchmarkCase.id,
                task: benchmarkCase.task,
                title: benchmarkCase.title,
                status: "failed",
                latencyMs: Date.now() - startedAt,
                rawOutput: null,
                checks: [],
                passed: false,
                error:
                    error instanceof Error
                        ? error.message
                        : "unknown benchmark error",
            };
            results.push(result);
            await writeFile(
                path.join(outputDirectory, `${benchmarkCase.id}.json`),
                JSON.stringify(result, null, 2),
                "utf8"
            );
            console.error(
                `${benchmarkCase.id}: ERROR (${result.latencyMs} ms) ${result.error}`
            );
        }
    }

    const completed = results.filter(
        (result) => result.status === "completed"
    );
    const latencies = completed.map((result) => result.latencyMs);
    const summary = {
        benchmarkVersion: LOCAL_MODEL_BENCHMARK_VERSION,
        model: MODEL,
        ollamaBaseUrl: OLLAMA_BASE_URL,
        runStartedAt,
        runCompletedAt: new Date().toISOString(),
        totalCases: results.length,
        completedCases: completed.length,
        passedCases: results.filter((result) => result.passed).length,
        failedCases: results.filter((result) => !result.passed).length,
        errorCases: results.filter((result) => result.status === "failed")
            .length,
        averageLatencyMs:
            latencies.length > 0
                ? Math.round(
                      latencies.reduce((sum, value) => sum + value, 0) /
                          latencies.length
                  )
                : 0,
        p95LatencyMs: percentile(latencies, 0.95),
        byTask: Object.fromEntries(
            [
                "profile_extraction",
                "intent",
                "sales_reply",
                "advisor",
            ].map((task) => {
                const taskResults = results.filter(
                    (result) => result.task === task
                );
                return [
                    task,
                    {
                        total: taskResults.length,
                        passed: taskResults.filter(
                            (result) => result.passed
                        ).length,
                    },
                ];
            })
        ),
        results,
    };
    await writeFile(
        path.join(outputDirectory, "summary.json"),
        JSON.stringify(summary, null, 2),
        "utf8"
    );
    console.log(`Summary: ${path.join(outputDirectory, "summary.json")}`);
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
