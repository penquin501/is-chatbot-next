import { z } from "zod";

import { INTENT_ROUTER_PROMPT } from "../../../lib/recommendation/intent-router-prompt.ts";
import { PROFILE_EXTRACTION_PROMPT } from "../../../lib/recommendation/profile-extraction-prompt.ts";
import type { PilotCallDefinition } from "./role-evaluation-pilot.ts";

export const ROLE_EVALUATION_PROMPT_CONTRACT_VERSION =
    "role-evaluation-prompt-contract-v1" as const;

const FORBIDDEN_EVALUATOR_KEYS = [
    "evaluationSpec",
    "expectedBehavior",
    "prohibitedBehavior",
    "expectedOutput",
    "deterministicChecks",
    "aiJudgeChecks",
    "humanReviewTriggers",
    "rubric",
] as const;

const salesQuestioningPrompt = `
You are a Thai used-car sales assistant. Continue naturally from only the
provided conversation and current state. Respect a user's choice not to answer.
Ask at most one necessary question, never repeat a skipped question, never
invent a vehicle, price or requirement, and never insult, pressure or decide
for the user. Reply in concise natural Thai text only. Do not output JSON or
Markdown.
`.trim();

const salesExplanationPrompt = `
You are a Thai used-car sales assistant explaining an existing ranked vehicle
snapshot. Use only the supplied candidates, ranks and facts. Never change a
number, add another vehicle or fill missing data. State important uncertainty,
explain useful trade-offs, suggest a practical verification step and leave the
decision to the user. Reply in natural Thai text only. Do not output JSON or
Markdown.
`.trim();

const advisorPrompt = `
You are a used-car advisor performing exactly the requested advisor operation.
Analyse only the immutable ranked Top-5 snapshot. Use supplied facts exactly;
never invent condition, mileage, history, documents, finance or inspection
results. Explain grounded implications and trade-offs, identify practical next
checks, disclose missing evidence and never guarantee condition or force a
winner. Reply in clear natural Thai text only. Do not output JSON or Markdown.
`.trim();

const promptEnvelopeSchema = z
    .object({
        contractVersion: z.literal(ROLE_EVALUATION_PROMPT_CONTRACT_VERSION),
        task: z.enum([
            "intent",
            "requirement",
            "sales_questioning",
            "sales_explanation",
            "advisor",
        ]),
        runtimeRole: z.enum(["intent", "profile", "sales", "advisor"]),
        outputMode: z.enum(["exact_label", "strict_json", "thai_text"]),
        temperature: z.number().min(0).max(2),
        maxOutputTokens: z.number().int().positive(),
        systemPrompt: z.string().trim().min(1),
        userPrompt: z.string().trim().min(1),
    })
    .strict();

export type RoleEvaluationPromptEnvelope = z.infer<
    typeof promptEnvelopeSchema
>;

function intentUserPrompt(input: PilotCallDefinition["modelInput"]): string {
    if (input.previousAssistantMessage) {
        return `Previous assistant message (what the bot just asked):\n"${input.previousAssistantMessage}"\n\nUser's reply: ${input.userMessage}`;
    }
    return input.userMessage;
}

function requirementUserPrompt(
    input: PilotCallDefinition["modelInput"]
): string {
    return JSON.stringify({
        messageId: "evaluation-message",
        message: input.userMessage,
        previousQuestion: input.previousAssistantMessage,
        currentUnderstanding: input.currentState ?? {},
        questionState:
            input.currentState && "skippedQuestionKey" in input.currentState
                ? {
                      skippedQuestionKey:
                          input.currentState.skippedQuestionKey,
                  }
                : {},
    });
}

function structuredUserPrompt(
    input: PilotCallDefinition["modelInput"]
): string {
    return JSON.stringify(input);
}

function assertNoEvaluatorLeakage(envelope: RoleEvaluationPromptEnvelope): void {
    const serialized = JSON.stringify(envelope);
    for (const key of FORBIDDEN_EVALUATOR_KEYS) {
        if (serialized.includes(key)) {
            throw new Error(`Evaluator-only key leaked into prompt: ${key}`);
        }
    }
}

export function buildRoleEvaluationPrompt(
    call: PilotCallDefinition
): RoleEvaluationPromptEnvelope {
    const taskConfig = {
        intent: {
            outputMode: "exact_label" as const,
            maxOutputTokens: 8,
            systemPrompt: INTENT_ROUTER_PROMPT,
            userPrompt: intentUserPrompt(call.modelInput),
        },
        requirement: {
            outputMode: "strict_json" as const,
            maxOutputTokens: 1_200,
            systemPrompt: PROFILE_EXTRACTION_PROMPT,
            userPrompt: requirementUserPrompt(call.modelInput),
        },
        sales_questioning: {
            outputMode: "thai_text" as const,
            maxOutputTokens: 1_200,
            systemPrompt: salesQuestioningPrompt,
            userPrompt: structuredUserPrompt(call.modelInput),
        },
        sales_explanation: {
            outputMode: "thai_text" as const,
            maxOutputTokens: 1_200,
            systemPrompt: salesExplanationPrompt,
            userPrompt: structuredUserPrompt(call.modelInput),
        },
        advisor: {
            outputMode: "thai_text" as const,
            maxOutputTokens: 2_800,
            systemPrompt: advisorPrompt,
            userPrompt: structuredUserPrompt(call.modelInput),
        },
    }[call.task];
    const envelope = promptEnvelopeSchema.parse({
        contractVersion: ROLE_EVALUATION_PROMPT_CONTRACT_VERSION,
        task: call.task,
        runtimeRole: call.runtimeRole,
        temperature: 0,
        ...taskConfig,
    });
    assertNoEvaluatorLeakage(envelope);
    return envelope;
}

export function buildRoleEvaluationPilotPrompts(
    calls: PilotCallDefinition[]
): RoleEvaluationPromptEnvelope[] {
    return calls.map(buildRoleEvaluationPrompt);
}
