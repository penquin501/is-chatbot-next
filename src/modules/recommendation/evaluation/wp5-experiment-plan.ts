import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import {
    wp5ExperimentPlanSchema,
    type Wp5ExperimentPlan,
} from "./wp5-experiment-plan.schema.ts";
import { PHASE_B_MODEL } from "./phase-b-architecture-contract.ts";

const ALL_PROFILE_IDS = SYNTHETIC_PROFILE_DATASET.profiles.map(
    (profile) => profile.id
);

const ARCHITECTURE_PROFILE_IDS = [
    "SP-C-01",
    "SP-C-02",
    "SP-C-03",
    "SP-C-04",
    "SP-C-05",
    "SP-C-06",
    "SP-A-03",
    "SP-A-04",
];

const PERSONALIZATION_PROFILE_IDS = [
    "SP-H-01",
    "SP-H-02",
    "SP-H-03",
    "SP-H-04",
    "SP-R-01",
    "SP-R-02",
    "SP-R-03",
    "SP-R-04",
];

export const WP5_EXPERIMENT_PLAN: Wp5ExperimentPlan =
    wp5ExperimentPlanSchema.parse({
        schemaVersion: "wp5-experiment-plan-v1",
        protocolVersion: "wp5-protocol-v3",
        datasetVersion: SYNTHETIC_PROFILE_DATASET.datasetVersion,
        evaluatorVersion: "requirement-understanding-v1",
        status: "planned",
        parameters: {
            samplingMode: "provider_default",
            temperature: null,
            maxOutputTokens: 4000,
            timeoutMs: 120_000,
            technicalRetryLimit: 1,
            qualityRetryLimit: 0,
            seed: null,
        },
        failurePolicy: {
            technicalFailures: [
                "network_or_transport_error",
                "provider_timeout",
                "authentication_or_quota_error",
                "provider_5xx",
            ],
            qualityFailures: [
                "invalid_structured_output",
                "missing_or_unsupported_requirement",
                "guardrail_or_profile_safety_failure",
            ],
            includeRetryInPrimaryResult: false,
        },
        storage: {
            rawResultLocation: "artifacts/experiments/<experiment-id>/raw",
            aggregateLocation:
                "artifacts/experiments/<experiment-id>/summary.json",
            metricsLocation: "supabase:model_run_metrics",
            supabaseStoresContent: false,
        },
        phases: [
            {
                id: "A",
                experimentId: "wp5-a-model-comparison-v1",
                purpose:
                    "Compare requirement understanding across three model/provider conditions.",
                profileIds: ALL_PROFILE_IDS,
                conditions: [
                    {
                        id: "openai-luna",
                        label: "OpenAI quality/cost-balanced candidate",
                        provider: "openai",
                        model: "gpt-5.6-luna",
                        availability: "confirmed",
                        blocker: null,
                    },
                    {
                        id: "claude-sonnet",
                        label: "Claude quality reference",
                        provider: "anthropic",
                        model: "claude-sonnet-5",
                        availability: "confirmed",
                        blocker: null,
                    },
                    {
                        id: "openrouter-qwen",
                        label: "OpenRouter Qwen low-cost reference",
                        provider: "openrouter",
                        model: "qwen/qwen3-235b-a22b-2507",
                        availability: "confirmed",
                        blocker: null,
                    },
                ],
                plannedConversations: 72,
                budgetLimitThb: 800,
            },
            {
                id: "B",
                experimentId: "wp5-b-architecture-comparison-v1",
                purpose:
                    "Compare Single, Full Multi and Conditional Multi-Agent on the same complex cases.",
                profileIds: ARCHITECTURE_PROFILE_IDS,
                conditions: [
                    {
                        id: "single",
                        label: "Single-Agent",
                        provider: PHASE_B_MODEL.provider,
                        model: PHASE_B_MODEL.model,
                        availability: "confirmed",
                        blocker: null,
                    },
                    {
                        id: "full-multi",
                        label: "Full Multi-Agent",
                        provider: PHASE_B_MODEL.provider,
                        model: PHASE_B_MODEL.model,
                        availability: "confirmed",
                        blocker: null,
                    },
                    {
                        id: "conditional-multi",
                        label: "Conditional Multi-Agent",
                        provider: PHASE_B_MODEL.provider,
                        model: PHASE_B_MODEL.model,
                        availability: "confirmed",
                        blocker: null,
                    },
                ],
                plannedConversations: 24,
                budgetLimitThb: 900,
            },
            {
                id: "C",
                experimentId: "wp5-c-personalization-comparison-v1",
                purpose:
                    "Compare no personalization, current profile and profile plus cross-session memory.",
                profileIds: PERSONALIZATION_PROFILE_IDS,
                conditions: [
                    {
                        id: "no-personalization",
                        label: "No personalization",
                        provider: null,
                        model: "selected-from-phase-a",
                        availability: "preflight_required",
                        blocker:
                            "The selected model is determined only after Phase A is complete.",
                    },
                    {
                        id: "current-profile",
                        label: "Current profile",
                        provider: null,
                        model: "selected-from-phase-a",
                        availability: "preflight_required",
                        blocker:
                            "The selected model is determined only after Phase A is complete.",
                    },
                    {
                        id: "profile-and-memory",
                        label: "Current profile plus cross-session memory",
                        provider: null,
                        model: "selected-from-phase-a",
                        availability: "preflight_required",
                        blocker:
                            "The selected model is determined only after Phase A is complete.",
                    },
                ],
                plannedConversations: 24,
                budgetLimitThb: 600,
            },
        ],
        plannedConversationTotal: 120,
        apiBudgetLimitThb: 3000,
        experimentBudgetLimitThb: 2300,
        preflightRequired: true,
        exclusions: [
            "No provider call is authorized by this plan.",
            "No production prompt, routing, ranking or chat UI change.",
            "No real participant or sales-history claim.",
            "No outcome-driven dataset, evaluator or threshold change.",
        ],
    });
