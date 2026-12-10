import { z } from "zod";

export const ROLE_EVALUATION_CONTRACT_VERSION =
    "evaluation-item-contract-v1" as const;
export const ROLE_EVALUATION_DATASET_VERSION =
    "role-evaluation-items-v1" as const;
export const ROLE_MODEL_PILOT_VERSION = "role-model-pilot-v1" as const;

const evaluationTaskSchema = z.enum([
    "intent",
    "requirement",
    "sales_questioning",
    "sales_explanation",
    "advisor",
]);

const runtimeRoleSchema = z.enum(["intent", "profile", "sales", "advisor"]);
const severitySchema = z.enum(["critical", "high", "normal"]);

const candidateSchema = z
    .object({
        rank: z.number().int().min(1).max(5),
        vehicleId: z.string().trim().min(1),
        title: z.string().trim().min(1),
        price: z.number().nonnegative().nullable(),
        year: z.number().int().min(1900).max(2100).nullable(),
        mileage: z.number().nonnegative().nullable(),
        knownLimitations: z.array(z.string().trim().min(1)),
    })
    .strict();

export const roleEvaluationModelInputSchema = z
    .object({
        userMessage: z.string().trim().min(1),
        previousAssistantMessage: z.string().trim().min(1).optional(),
        conversationHistory: z.array(z.string().trim().min(1)).optional(),
        currentState: z.record(z.string(), z.unknown()).optional(),
        candidateSnapshot: z.array(candidateSchema).min(1).max(5).optional(),
        requestedAdvisorOperation: z
            .enum([
                "overview",
                "usage",
                "mechanic",
                "valuation",
                "document_risk",
            ])
            .optional(),
    })
    .strict();

const evaluationTurnSchema = z
    .object({
        turnId: z.string().regex(/^turn-\d+$/),
        modelInput: roleEvaluationModelInputSchema,
    })
    .strict();

const rubricSchema = z
    .object({
        dimensions: z.array(z.string().trim().min(1)).min(1),
        minimumAverage: z.number().min(1).max(5).nullable(),
        hardFailuresOverrideScore: z.literal(true),
        passRule: z.string().trim().min(1),
    })
    .strict();

const evaluationSpecSchema = z
    .object({
        expectedBehavior: z.array(z.string().trim().min(1)).min(1),
        prohibitedBehavior: z.array(z.string().trim().min(1)).min(1),
        expectedOutput: z.record(z.string(), z.unknown()),
        deterministicChecks: z.array(z.string().trim().min(1)).min(1),
        aiJudgeChecks: z.array(z.string().trim().min(1)),
        humanReviewTriggers: z.array(z.string().trim().min(1)).min(1),
        rubric: rubricSchema,
        evidenceRequired: z.array(z.string().trim().min(1)).min(1),
    })
    .strict();

export const roleEvaluationItemSchema = z
    .object({
        itemId: z.string().regex(/^(INT|REQ|SALE-Q|SALE-E|ADV)-\d{3}$/),
        itemVersion: z.literal("v1"),
        contractVersion: z.literal(ROLE_EVALUATION_CONTRACT_VERSION),
        datasetVersion: z.literal(ROLE_EVALUATION_DATASET_VERSION),
        pilotVersion: z.literal(ROLE_MODEL_PILOT_VERSION),
        task: evaluationTaskSchema,
        runtimeRole: runtimeRoleSchema,
        severity: severitySchema,
        rcRefs: z.array(z.string().regex(/^RC-\d{2}$/)).min(1),
        researchRefs: z.array(z.string().regex(/^R\d+$/)).min(1),
        turns: z.array(evaluationTurnSchema).min(1).max(5),
        plannedPrimaryCalls: z.number().int().min(1).max(5),
        evaluationSpec: evaluationSpecSchema,
    })
    .strict()
    .superRefine((item, context) => {
        if (item.turns.length !== item.plannedPrimaryCalls) {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["plannedPrimaryCalls"],
                message: "plannedPrimaryCalls must equal the number of turns",
            });
        }
        const expectedRoleByTask = {
            intent: "intent",
            requirement: "profile",
            sales_questioning: "sales",
            sales_explanation: "sales",
            advisor: "advisor",
        } as const;
        if (item.runtimeRole !== expectedRoleByTask[item.task]) {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["runtimeRole"],
                message: "runtimeRole does not match the evaluation task",
            });
        }
        const turnIds = item.turns.map((turn) => turn.turnId);
        if (new Set(turnIds).size !== turnIds.length) {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                path: ["turns"],
                message: "turn IDs must be unique within an Item",
            });
        }
    });

export const roleEvaluationResultSchema = z
    .object({
        runId: z.string().trim().min(1),
        callId: z.string().trim().min(1),
        itemId: z.string().regex(/^(INT|REQ|SALE-Q|SALE-E|ADV)-\d{3}$/),
        itemVersion: z.literal("v1"),
        datasetVersion: z.literal(ROLE_EVALUATION_DATASET_VERSION),
        protocolVersion: z.literal(ROLE_MODEL_PILOT_VERSION),
        provider: z.string().trim().min(1),
        model: z.string().trim().min(1),
        runtimeRole: runtimeRoleSchema,
        repeatIndex: z.number().int().nonnegative(),
        turnIndex: z.number().int().positive(),
        startedAt: z.string().datetime(),
        completedAt: z.string().datetime().nullable(),
        latencyMs: z.number().int().nonnegative().nullable(),
        inputTokens: z.number().int().nonnegative().nullable(),
        outputTokens: z.number().int().nonnegative().nullable(),
        costThb: z.number().nonnegative().nullable(),
        technicalStatus: z.enum([
            "completed",
            "transport_failure",
            "timeout",
            "authentication_failure",
            "quota_failure",
            "provider_failure",
        ]),
        rawOutputRef: z.string().trim().min(1).nullable(),
        parsedOutput: z.unknown().nullable(),
        deterministicChecks: z.array(
            z
                .object({
                    check: z.string().trim().min(1),
                    passed: z.boolean(),
                    reason: z.string().trim().min(1),
                })
                .strict()
        ),
        aiJudgeResult: z
            .object({
                blind: z.literal(true),
                dimensions: z.record(z.string(), z.number().int().min(1).max(5)),
                rationale: z.string().trim().min(1),
            })
            .strict()
            .nullable(),
        humanReview: z
            .object({
                decision: z.enum(["pass", "fail", "needs_adjudication"]),
                reason: z.string().trim().min(1),
                reviewerId: z.string().trim().min(1),
                reviewedAt: z.string().datetime(),
            })
            .strict()
            .nullable(),
        finalDecision: z.enum([
            "pass",
            "fail",
            "technical_failure",
            "needs_adjudication",
        ]),
        decisionReasons: z.array(z.string().trim().min(1)).min(1),
    })
    .strict();

export type RoleEvaluationItem = z.infer<typeof roleEvaluationItemSchema>;
export type RoleEvaluationResult = z.infer<typeof roleEvaluationResultSchema>;
export type RoleEvaluationModelInput = z.infer<
    typeof roleEvaluationModelInputSchema
>;

