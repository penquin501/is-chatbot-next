import { z } from "zod";

const experimentConditionSchema = z
    .object({
        id: z.string().trim().min(1),
        label: z.string().trim().min(1),
        provider: z.string().trim().min(1).nullable(),
        model: z.string().trim().min(1),
        availability: z.enum(["confirmed", "preflight_required"]),
        blocker: z.string().trim().min(1).nullable(),
    })
    .strict();

const experimentPhaseSchema = z
    .object({
        id: z.enum(["A", "B", "C"]),
        experimentId: z.string().regex(/^wp5-[abc]-[a-z-]+-v\d+$/),
        purpose: z.string().trim().min(1),
        profileIds: z.array(z.string().regex(/^SP-(S|C|A|H|R)-\d{2}$/)).min(1),
        conditions: z.array(experimentConditionSchema).length(3),
        plannedConversations: z.number().int().positive(),
        budgetLimitThb: z.number().positive(),
    })
    .strict();

export const wp5ExperimentPlanSchema = z
    .object({
        schemaVersion: z.literal("wp5-experiment-plan-v1"),
        protocolVersion: z.literal("wp5-protocol-v3"),
        datasetVersion: z.string().regex(/^wp5-synthetic-\d{4}-\d{2}-\d{2}-v\d+$/),
        evaluatorVersion: z.literal("requirement-understanding-v1"),
        status: z.literal("planned"),
        parameters: z
            .object({
                samplingMode: z.literal("provider_default"),
                temperature: z.null(),
                maxOutputTokens: z.number().int().positive(),
                timeoutMs: z.number().int().positive(),
                technicalRetryLimit: z.literal(1),
                qualityRetryLimit: z.literal(0),
                seed: z.null(),
            })
            .strict(),
        failurePolicy: z
            .object({
                technicalFailures: z.array(z.string().trim().min(1)).min(1),
                qualityFailures: z.array(z.string().trim().min(1)).min(1),
                includeRetryInPrimaryResult: z.literal(false),
            })
            .strict(),
        storage: z
            .object({
                rawResultLocation: z.literal(
                    "artifacts/experiments/<experiment-id>/raw"
                ),
                aggregateLocation: z.literal(
                    "artifacts/experiments/<experiment-id>/summary.json"
                ),
                metricsLocation: z.literal("supabase:model_run_metrics"),
                supabaseStoresContent: z.literal(false),
            })
            .strict(),
        phases: z.tuple([
            experimentPhaseSchema,
            experimentPhaseSchema,
            experimentPhaseSchema,
        ]),
        plannedConversationTotal: z.literal(120),
        apiBudgetLimitThb: z.literal(3000),
        experimentBudgetLimitThb: z.literal(2300),
        preflightRequired: z.literal(true),
        exclusions: z.array(z.string().trim().min(1)).min(1),
    })
    .strict();

export type Wp5ExperimentPlan = z.infer<typeof wp5ExperimentPlanSchema>;
