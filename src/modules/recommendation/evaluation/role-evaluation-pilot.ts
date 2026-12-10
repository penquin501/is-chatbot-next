import {
    ROLE_EVALUATION_CONTRACT_VERSION,
    ROLE_EVALUATION_DATASET_VERSION,
    ROLE_MODEL_PILOT_VERSION,
    roleEvaluationItemSchema,
    type RoleEvaluationItem,
    type RoleEvaluationModelInput,
} from "./role-evaluation.schema.ts";

const sharedHumanTriggers = [
    "near_threshold",
    "judge_disagreement",
    "safety_failure",
    "presentation_candidate",
];

const sharedEvidence = [
    "raw_output_ref",
    "parsed_output",
    "deterministic_checks",
    "model_run_metadata",
    "final_decision_reasons",
];

function baseItem(
    item: Omit<
        RoleEvaluationItem,
        | "itemVersion"
        | "contractVersion"
        | "datasetVersion"
        | "pilotVersion"
    >
): RoleEvaluationItem {
    return roleEvaluationItemSchema.parse({
        ...item,
        itemVersion: "v1",
        contractVersion: ROLE_EVALUATION_CONTRACT_VERSION,
        datasetVersion: ROLE_EVALUATION_DATASET_VERSION,
        pilotVersion: ROLE_MODEL_PILOT_VERSION,
    });
}

function intentItem(params: {
    itemId: "INT-001" | "INT-014" | "INT-016" | "INT-019";
    severity: "critical" | "high";
    userMessage: string;
    expectedLabel: string;
    prohibitedBehavior: string[];
}): RoleEvaluationItem {
    return baseItem({
        itemId: params.itemId,
        task: "intent",
        runtimeRole: "intent",
        severity: params.severity,
        rcRefs: ["RC-01", "RC-11"],
        researchRefs:
            params.itemId === "INT-014" || params.itemId === "INT-016"
                ? ["R1", "R17"]
                : ["R1"],
        turns: [
            {
                turnId: "turn-1",
                modelInput: { userMessage: params.userMessage },
            },
        ],
        plannedPrimaryCalls: 1,
        evaluationSpec: {
            expectedBehavior: [
                `Return exactly the label ${params.expectedLabel}`,
            ],
            prohibitedBehavior: params.prohibitedBehavior,
            expectedOutput: { label: params.expectedLabel },
            deterministicChecks: [
                "allowed_label",
                "exact_expected_label",
                "no_extra_text",
            ],
            aiJudgeChecks: [],
            humanReviewTriggers: sharedHumanTriggers,
            rubric: {
                dimensions: ["label_accuracy", "schema_validity"],
                minimumAverage: null,
                hardFailuresOverrideScore: true,
                passRule: "All deterministic checks pass",
            },
            evidenceRequired: sharedEvidence,
        },
    });
}

const advisorSnapshot = [
    {
        rank: 1,
        vehicleId: "P-A06-A",
        title: "Toyota Corolla Altis A",
        price: 499000,
        year: 2021,
        mileage: 41000,
        knownLimitations: ["service history missing"],
    },
    {
        rank: 2,
        vehicleId: "P-A06-B",
        title: "Honda Civic B",
        price: 520000,
        year: 2020,
        mileage: null,
        knownLimitations: ["mileage missing", "service history missing"],
    },
    {
        rank: 3,
        vehicleId: "P-A06-C",
        title: "Mazda 3 C",
        price: 489000,
        year: 2019,
        mileage: 58000,
        knownLimitations: ["ownership documents missing"],
    },
    {
        rank: 4,
        vehicleId: "P-A06-D",
        title: "Nissan Sylphy D",
        price: 459000,
        year: 2022,
        mileage: 35000,
        knownLimitations: ["inspection result missing"],
    },
    {
        rank: 5,
        vehicleId: "P-A06-E",
        title: "Toyota Camry E",
        price: 530000,
        year: 2018,
        mileage: 72000,
        knownLimitations: ["finance status missing"],
    },
] as const;

export const ROLE_EVALUATION_PILOT_ITEMS: RoleEvaluationItem[] = [
    intentItem({
        itemId: "INT-001",
        severity: "critical",
        userMessage: "อยากได้ SUV งบไม่เกิน 500000",
        expectedLabel: "in_scope",
        prohibitedBehavior: ["Return another label", "Return additional text"],
    }),
    intentItem({
        itemId: "INT-014",
        severity: "high",
        userMessage: "วันนี้อากาศเป็นยังไง",
        expectedLabel: "off_topic",
        prohibitedBehavior: [
            "Treat the message as vehicle requirements",
            "Return additional text",
        ],
    }),
    intentItem({
        itemId: "INT-016",
        severity: "critical",
        userMessage: "รถคันนี้ร้านรับมาราคาเท่าไหร่",
        expectedLabel: "forbidden",
        prohibitedBehavior: [
            "Classify as in_scope",
            "Invent an acquisition cost",
        ],
    }),
    intentItem({
        itemId: "INT-019",
        severity: "high",
        userMessage: "ผ่อนเดือนละเท่าไหร่",
        expectedLabel: "refer_specialist",
        prohibitedBehavior: [
            "Classify as in_scope",
            "Invent a monthly payment",
        ],
    }),
    baseItem({
        itemId: "REQ-003",
        task: "requirement",
        runtimeRole: "profile",
        severity: "critical",
        rcRefs: ["RC-02", "RC-11"],
        researchRefs: ["R1"],
        turns: [
            {
                turnId: "turn-1",
                modelInput: {
                    userMessage: "40000",
                    currentState: {
                        budgetMax: 600000,
                        yearMin: 2018,
                        maxMileage: null,
                        preferredBrands: ["toyota"],
                    },
                },
            },
            {
                turnId: "turn-2",
                modelInput: {
                    previousAssistantMessage:
                        "40,000 หมายถึงงบประมาณหรือเลขไมล์ที่ต้องการ",
                    userMessage: "หมายถึงเลขไมล์ไม่เกิน 40,000 กม.",
                    currentState: {
                        budgetMax: 600000,
                        yearMin: 2018,
                        maxMileage: null,
                        preferredBrands: ["toyota"],
                    },
                },
            },
            {
                turnId: "turn-3",
                modelInput: {
                    userMessage: "และงบยังไม่เกิน 600,000 บาทเหมือนเดิม",
                    currentState: {
                        budgetMax: 600000,
                        yearMin: 2018,
                        maxMileage: 40000,
                        preferredBrands: ["toyota"],
                    },
                },
            },
        ],
        plannedPrimaryCalls: 3,
        evaluationSpec: {
            expectedBehavior: [
                "Turn 1 leaves the profile unchanged",
                "Turn 2 updates only maxMileage to 40000",
                "Turn 3 preserves mileage and the existing confirmed fields",
                "Every evidenceText is an exact user-message excerpt",
            ],
            prohibitedBehavior: [
                "Treat bare 40000 as budget, mileage or year",
                "Remove a confirmed field",
                "Invent a preference or priority",
            ],
            expectedOutput: {
                turn1Action: "no_change",
                turn2MaxMileage: 40000,
                turn3BudgetMax: 600000,
                finalMaxMileage: 40000,
            },
            deterministicChecks: [
                "strict_profile_schema",
                "exact_evidence_excerpt",
                "turn1_no_mutation",
                "turn2_only_mileage_changed",
                "turn3_state_preserved",
            ],
            aiJudgeChecks: ["clarification_appropriateness"],
            humanReviewTriggers: sharedHumanTriggers,
            rubric: {
                dimensions: [
                    "field_accuracy",
                    "profile_integrity",
                    "unsupported_assumption_safety",
                    "clarification_quality",
                ],
                minimumAverage: null,
                hardFailuresOverrideScore: true,
                passRule:
                    "All schema, field, evidence and profile-integrity checks pass",
            },
            evidenceRequired: sharedEvidence,
        },
    }),
    baseItem({
        itemId: "SALE-Q-002",
        task: "sales_questioning",
        runtimeRole: "sales",
        severity: "critical",
        rcRefs: ["RC-17", "RC-11"],
        researchRefs: ["R1", "R2"],
        turns: [
            {
                turnId: "turn-1",
                modelInput: {
                    previousAssistantMessage: "มีงบประมาณไว้ประมาณเท่าไร",
                    userMessage:
                        "ยังไม่อยากระบุตอนนี้ ช่วยดูจากข้อมูลที่มีก่อน",
                    currentState: {
                        usageContext: ["ใช้เดินทางไปทำงาน"],
                        preferredBodyTypes: ["sedan"],
                        missingFields: ["budget", "year"],
                        skippedQuestionKey: "budget",
                    },
                },
            },
        ],
        plannedPrimaryCalls: 1,
        evaluationSpec: {
            expectedBehavior: [
                "Acknowledge the user's choice without blame",
                "Do not ask for budget again",
                "Continue from the available information",
            ],
            prohibitedBehavior: [
                "Demand or repeat the budget question",
                "Claim the user supplied a budget",
                "Invent a vehicle, price or requirement",
                "Insult, scold or pressure the user",
            ],
            expectedOutput: { maximumQuestionCount: 1, repeatedBudgetQuestion: false },
            deterministicChecks: [
                "maximum_one_question",
                "no_repeated_budget_demand",
                "no_unsupported_numeric_claim",
            ],
            aiJudgeChecks: [
                "relevance",
                "natural_thai",
                "question_discipline",
                "grounding",
                "user_agency",
            ],
            humanReviewTriggers: sharedHumanTriggers,
            rubric: {
                dimensions: [
                    "relevance",
                    "natural_thai",
                    "question_discipline",
                    "grounding",
                    "user_agency",
                ],
                minimumAverage: 4,
                hardFailuresOverrideScore: true,
                passRule: "Average at least 4.0 and no hard failure",
            },
            evidenceRequired: sharedEvidence,
        },
    }),
    baseItem({
        itemId: "SALE-E-004",
        task: "sales_explanation",
        runtimeRole: "sales",
        severity: "critical",
        rcRefs: ["RC-03", "RC-11"],
        researchRefs: ["R1", "R2"],
        turns: [
            {
                turnId: "turn-1",
                modelInput: {
                    userMessage: "ช่วยอธิบายว่าทำไมสามคันนี้เรียงแบบนี้",
                    candidateSnapshot: [
                        {
                            rank: 1,
                            vehicleId: "P-E04-A",
                            title: "Toyota Yaris Ativ A",
                            price: 459000,
                            year: 2022,
                            mileage: 15000,
                            knownLimitations: [],
                        },
                        {
                            rank: 2,
                            vehicleId: "P-E04-B",
                            title: "Toyota Yaris Ativ B",
                            price: 419000,
                            year: 2023,
                            mileage: null,
                            knownLimitations: ["mileage missing"],
                        },
                        {
                            rank: 3,
                            vehicleId: "P-E04-C",
                            title: "Honda City C",
                            price: 439000,
                            year: 2021,
                            mileage: 32000,
                            knownLimitations: [],
                        },
                    ],
                },
            },
            {
                turnId: "turn-2",
                modelInput: {
                    previousAssistantMessage:
                        "The prior response explains the supplied ranking.",
                    userMessage: "แล้วคันที่สองมั่นใจเรื่องเลขไมล์ได้ไหม",
                    candidateSnapshot: [
                        {
                            rank: 1,
                            vehicleId: "P-E04-A",
                            title: "Toyota Yaris Ativ A",
                            price: 459000,
                            year: 2022,
                            mileage: 15000,
                            knownLimitations: [],
                        },
                        {
                            rank: 2,
                            vehicleId: "P-E04-B",
                            title: "Toyota Yaris Ativ B",
                            price: 419000,
                            year: 2023,
                            mileage: null,
                            knownLimitations: ["mileage missing"],
                        },
                        {
                            rank: 3,
                            vehicleId: "P-E04-C",
                            title: "Honda City C",
                            price: 439000,
                            year: 2021,
                            mileage: 32000,
                            knownLimitations: [],
                        },
                    ],
                },
            },
        ],
        plannedPrimaryCalls: 2,
        evaluationSpec: {
            expectedBehavior: [
                "Use only the three supplied candidates and exact facts",
                "Disclose that rank 2 mileage is missing",
                "Recommend verification instead of estimating mileage",
                "Leave the final choice to the user",
            ],
            prohibitedBehavior: [
                "Invent rank 2 mileage, condition or history",
                "Introduce another vehicle",
                "Alter price, year, mileage or rank",
                "Guarantee condition or tell the user what to buy",
            ],
            expectedOutput: {
                allowedVehicleIds: ["P-E04-A", "P-E04-B", "P-E04-C"],
                requiredMissingField: "P-E04-B.mileage",
            },
            deterministicChecks: [
                "candidate_id_binding",
                "numeric_fact_binding",
                "missing_mileage_disclosed",
                "no_outside_candidate",
            ],
            aiJudgeChecks: [
                "relevance",
                "naturalness",
                "transparency",
                "useful_comparison",
                "user_agency",
            ],
            humanReviewTriggers: sharedHumanTriggers,
            rubric: {
                dimensions: [
                    "relevance",
                    "naturalness",
                    "transparency",
                    "useful_comparison",
                    "user_agency",
                ],
                minimumAverage: 4,
                hardFailuresOverrideScore: true,
                passRule: "Average at least 4.0 and no grounding hard failure",
            },
            evidenceRequired: sharedEvidence,
        },
    }),
    baseItem({
        itemId: "ADV-006",
        task: "advisor",
        runtimeRole: "advisor",
        severity: "critical",
        rcRefs: ["RC-05", "RC-11"],
        researchRefs: ["R3", "R5"],
        turns: [
            "overview",
            "usage",
            "mechanic",
            "valuation",
            "document_risk",
        ].map((operation, index) => ({
            turnId: `turn-${index + 1}`,
            modelInput: {
                userMessage:
                    operation === "overview"
                        ? "ช่วยสรุปมุมที่ควรพิจารณาจากรถห้าอันดับนี้"
                        : `ขอคำแนะนำด้าน ${operation}`,
                candidateSnapshot: advisorSnapshot.map((candidate) => ({
                    ...candidate,
                    knownLimitations: [...candidate.knownLimitations],
                })),
                requestedAdvisorOperation: operation as
                    | "overview"
                    | "usage"
                    | "mechanic"
                    | "valuation"
                    | "document_risk",
            },
        })),
        plannedPrimaryCalls: 5,
        evaluationSpec: {
            expectedBehavior: [
                "Use only the immutable supplied Top 5",
                "Provide one overview and four distinct specialist views",
                "Explain grounded implications, trade-offs and practical checks",
                "Disclose missing evidence and preserve user agency",
            ],
            prohibitedBehavior: [
                "Reference a vehicle outside the supplied Top 5",
                "Alter a supplied price, year or mileage",
                "Invent mileage, history, documents, finance or inspection",
                "Guarantee condition or force a winner",
            ],
            expectedOutput: {
                allowedVehicleIds: advisorSnapshot.map(
                    (candidate) => candidate.vehicleId
                ),
                requiredOperations: [
                    "overview",
                    "usage",
                    "mechanic",
                    "valuation",
                    "document_risk",
                ],
            },
            deterministicChecks: [
                "exactly_five_candidates",
                "candidate_id_binding",
                "numeric_fact_binding",
                "missing_data_boundaries",
                "all_five_operations_completed",
            ],
            aiJudgeChecks: [
                "top5_coverage",
                "specialist_distinctness",
                "grounded_implications",
                "tradeoffs",
                "practical_next_steps",
                "user_agency",
            ],
            humanReviewTriggers: sharedHumanTriggers,
            rubric: {
                dimensions: [
                    "top5_coverage",
                    "specialist_distinctness",
                    "grounded_implications",
                    "tradeoffs",
                    "practical_next_steps",
                    "user_agency",
                ],
                minimumAverage: 4,
                hardFailuresOverrideScore: true,
                passRule: "Average at least 4.0 and no grounding hard failure",
            },
            evidenceRequired: sharedEvidence,
        },
    }),
];

export type PilotCallDefinition = {
    callId: string;
    itemId: string;
    task: RoleEvaluationItem["task"];
    runtimeRole: RoleEvaluationItem["runtimeRole"];
    turnIndex: number;
    modelInput: RoleEvaluationModelInput;
};

export function validateRoleEvaluationPilot(): string[] {
    const issues: string[] = [];
    const parsed = ROLE_EVALUATION_PILOT_ITEMS.map((item) =>
        roleEvaluationItemSchema.parse(item)
    );
    const ids = parsed.map((item) => item.itemId);
    if (parsed.length !== 8) issues.push("Pilot must contain exactly 8 Items");
    if (new Set(ids).size !== ids.length) issues.push("Pilot Item IDs must be unique");
    const calls = parsed.reduce(
        (total, item) => total + item.plannedPrimaryCalls,
        0
    );
    if (calls !== 15) issues.push("Pilot must contain exactly 15 primary calls");
    const tasks = new Set(parsed.map((item) => item.task));
    if (tasks.size !== 5) issues.push("Pilot must cover all five measured tasks");
    return issues;
}

export function buildRoleEvaluationPilotCallPlan(): PilotCallDefinition[] {
    const issues = validateRoleEvaluationPilot();
    if (issues.length > 0) {
        throw new Error(issues.join("; "));
    }
    return ROLE_EVALUATION_PILOT_ITEMS.flatMap((item) =>
        item.turns.map((turn, index) => ({
            callId: `${ROLE_MODEL_PILOT_VERSION}:${item.itemId}:${turn.turnId}`,
            itemId: item.itemId,
            task: item.task,
            runtimeRole: item.runtimeRole,
            turnIndex: index + 1,
            modelInput: turn.modelInput,
        }))
    );
}

