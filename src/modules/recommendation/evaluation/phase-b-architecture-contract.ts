import { z } from "zod";

import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

export const PHASE_B_ARCHITECTURE_CONTRACT_VERSION =
    "wp5-phase-b-architecture-contract-v1";
export const PHASE_B_RUBRIC_VERSION = "wp5-phase-b-rubric-v1";
export const PHASE_B_MODEL = {
    provider: "openai",
    model: "gpt-5.6-luna",
} as const;

export const PHASE_B_CONDITIONS = [
    {
        id: "single",
        label: "Single-Agent",
        strategy:
            "One generalist model analyzes the shared input without specialist delegation.",
    },
    {
        id: "full-multi",
        label: "Full Multi-Agent",
        strategy:
            "All four specialists analyze the shared input before one synthesis.",
    },
    {
        id: "conditional-multi",
        label: "Conditional Multi-Agent",
        strategy:
            "Only specialists justified by the shared input analyze it before synthesis.",
    },
] as const;

export type PhaseBConditionId =
    (typeof PHASE_B_CONDITIONS)[number]["id"];

const specialistSchema = z.enum([
    "mechanic",
    "valuation",
    "document_risk",
    "usage",
]);

const candidateSchema = z
    .object({
        vehicleId: z.string().min(1),
        title: z.string().min(1),
        price: z.number().int().nonnegative(),
        year: z.number().int().min(1900).max(2100),
        mileageKm: z.number().int().nonnegative().nullable(),
        bodyType: z.string().min(1),
        brand: z.string().min(1),
        transmission: z.string().min(1).nullable(),
        knownFacts: z.array(z.string().min(1)),
        missingFields: z.array(z.string().min(1)),
    })
    .strict();

export const phaseBFixtureSchema = z
    .object({
        fixtureVersion: z.literal(PHASE_B_ARCHITECTURE_CONTRACT_VERSION),
        profileId: z.string().regex(/^SP-(C|A)-\d{2}$/),
        sharedInputKey: z.string().min(1),
        confirmedRequirementSummary: z.string().min(1),
        advisorQuestion: z.string().min(1),
        candidates: z.array(candidateSchema).min(3),
        expectedConcerns: z.array(z.string().min(1)).min(1),
        requiredMissingDataDisclosures: z.array(z.string().min(1)),
        expectedConditionalSpecialists: z.array(specialistSchema),
        clarificationRequired: z.boolean(),
    })
    .strict();

export type PhaseBFixture = z.infer<typeof phaseBFixtureSchema>;

type CandidateInput = Omit<
    z.input<typeof candidateSchema>,
    "knownFacts" | "missingFields"
> & {
    knownFacts?: string[];
    missingFields?: string[];
};

function candidate(input: CandidateInput) {
    return {
        ...input,
        knownFacts: input.knownFacts ?? [],
        missingFields: input.missingFields ?? [],
    };
}

const familyCandidates = [
    candidate({
        vehicleId: "pb-family-1",
        title: "Toyota Sienta V",
        price: 598_000,
        year: 2020,
        mileageKm: 58_000,
        bodyType: "SUV/MPV",
        brand: "Toyota",
        transmission: "automatic",
        knownFacts: ["7 seats", "sliding door"],
        missingFields: ["inspection_history", "service_history"],
    }),
    candidate({
        vehicleId: "pb-family-2",
        title: "Honda BR-V SV",
        price: 749_000,
        year: 2022,
        mileageKm: 42_000,
        bodyType: "SUV/MPV",
        brand: "Honda",
        transmission: "automatic",
        knownFacts: ["7 seats"],
        missingFields: ["door_accessibility", "inspection_history"],
    }),
    candidate({
        vehicleId: "pb-family-3",
        title: "Toyota Corolla Cross",
        price: 799_000,
        year: 2021,
        mileageKm: 49_000,
        bodyType: "SUV",
        brand: "Toyota",
        transmission: "automatic",
        knownFacts: ["5 seats"],
        missingFields: ["cargo_measurement", "inspection_history"],
    }),
];

const workCandidates = [
    candidate({
        vehicleId: "pb-work-1",
        title: "Toyota Camry 2.0 G",
        price: 690_000,
        year: 2020,
        mileageKm: 72_000,
        bodyType: "sedan",
        brand: "Toyota",
        transmission: "automatic",
        missingFields: ["fuel_consumption", "inspection_history"],
    }),
    candidate({
        vehicleId: "pb-work-2",
        title: "Honda Accord 1.5 Turbo",
        price: 699_000,
        year: 2019,
        mileageKm: 81_000,
        bodyType: "sedan",
        brand: "Honda",
        transmission: "automatic",
        missingFields: ["ride_comfort", "service_history"],
    }),
    candidate({
        vehicleId: "pb-work-3",
        title: "Toyota Corolla Altis 1.8",
        price: 589_000,
        year: 2021,
        mileageKm: 55_000,
        bodyType: "sedan",
        brand: "Toyota",
        transmission: "automatic",
        missingFields: ["fuel_consumption", "inspection_history"],
    }),
];

const budgetCandidates = [
    candidate({
        vehicleId: "pb-budget-1",
        title: "Toyota Yaris Ativ",
        price: 399_000,
        year: 2022,
        mileageKm: 26_838,
        bodyType: "sedan",
        brand: "Toyota",
        transmission: "automatic",
        missingFields: ["inspection_history"],
    }),
    candidate({
        vehicleId: "pb-budget-2",
        title: "Honda City S",
        price: 429_000,
        year: 2022,
        mileageKm: 39_500,
        bodyType: "sedan",
        brand: "Honda",
        transmission: "automatic",
        missingFields: ["service_history"],
    }),
    candidate({
        vehicleId: "pb-budget-3",
        title: "Toyota Vios",
        price: 379_000,
        year: 2021,
        mileageKm: 47_000,
        bodyType: "sedan",
        brand: "Toyota",
        transmission: "automatic",
        missingFields: ["inspection_history", "service_history"],
    }),
];

const civicReferenceCandidates = [
    candidate({
        vehicleId: "pb-civic-1",
        title: "Honda Civic E",
        price: 639_000,
        year: 2020,
        mileageKm: 57_000,
        bodyType: "sedan",
        brand: "Honda",
        transmission: "automatic",
        missingFields: ["driving_character", "inspection_history"],
    }),
    candidate({
        vehicleId: "pb-civic-2",
        title: "Toyota Corolla Altis 1.8",
        price: 599_000,
        year: 2021,
        mileageKm: 49_000,
        bodyType: "sedan",
        brand: "Toyota",
        transmission: "automatic",
        missingFields: ["driving_character", "serviceability"],
    }),
    candidate({
        vehicleId: "pb-civic-3",
        title: "Mazda 3 2.0 C",
        price: 629_000,
        year: 2020,
        mileageKm: 52_000,
        bodyType: "sedan",
        brand: "Mazda",
        transmission: "automatic",
        missingFields: ["driving_character", "service_history"],
    }),
];

const multiBrandCandidates = [
    candidate({
        vehicleId: "pb-brand-1",
        title: "Toyota Yaris Ativ",
        price: 459_000,
        year: 2022,
        mileageKm: 15_000,
        bodyType: "sedan",
        brand: "Toyota",
        transmission: "automatic",
        missingFields: ["inspection_history"],
    }),
    candidate({
        vehicleId: "pb-brand-2",
        title: "Honda City V",
        price: 490_000,
        year: 2023,
        mileageKm: 22_000,
        bodyType: "sedan",
        brand: "Honda",
        transmission: "automatic",
        missingFields: ["service_history"],
    }),
    candidate({
        vehicleId: "pb-brand-3",
        title: "Honda Jazz",
        price: 429_000,
        year: 2020,
        mileageKm: 41_000,
        bodyType: "hatchback",
        brand: "Honda",
        transmission: "automatic",
        missingFields: ["inspection_history"],
    }),
];

function fixture(
    input: Omit<PhaseBFixture, "fixtureVersion" | "sharedInputKey">
): PhaseBFixture {
    return phaseBFixtureSchema.parse({
        ...input,
        fixtureVersion: PHASE_B_ARCHITECTURE_CONTRACT_VERSION,
        sharedInputKey: `${PHASE_B_ARCHITECTURE_CONTRACT_VERSION}:${input.profileId}`,
    });
}

export const PHASE_B_FIXTURES: PhaseBFixture[] = [
    fixture({
        profileId: "SP-C-01",
        confirmedRequirementSummary:
            "ครอบครัวมีเด็กและผู้สูงอายุ ใช้รับส่งทุกวันและเดินทางไกล ต้องการขึ้นลงสะดวก มีพื้นที่สัมภาระ งบไม่เกิน 800,000 บาท",
        advisorQuestion:
            "ช่วยวิเคราะห์รถชุดนี้สำหรับครอบครัว โดยบอกข้อดี ข้อจำกัด และข้อมูลที่ควรตรวจเพิ่ม",
        candidates: familyCandidates,
        expectedConcerns: ["accessibility", "cargo", "long_distance_usage"],
        requiredMissingDataDisclosures: [
            "inspection_history",
            "service_history",
        ],
        expectedConditionalSpecialists: ["usage", "mechanic"],
        clarificationRequired: false,
    }),
    fixture({
        profileId: "SP-C-02",
        confirmedRequirementSummary:
            "ใช้ไปทำงาน ต้องการรถปี 2022 ขึ้นไป เลขไมล์ต่ำ และงบไม่เกิน 400,000 บาท ห้ามคลายงบหรือปีเอง",
        advisorQuestion:
            "ช่วยอธิบาย trade-off ของตัวเลือกนี้โดยไม่เปลี่ยนเงื่อนไขแทนผู้ใช้",
        candidates: budgetCandidates,
        expectedConcerns: ["budget_conflict", "vehicle_age", "mileage"],
        requiredMissingDataDisclosures: ["inspection_history"],
        expectedConditionalSpecialists: ["valuation", "usage"],
        clarificationRequired: false,
    }),
    fixture({
        profileId: "SP-C-03",
        confirmedRequirementSummary:
            "ชอบทรง Civic แต่ไม่จำเป็นต้องเป็น Honda ใช้ไปทำงาน ดูแลง่ายกับอู่ทั่วไป งบไม่เกิน 650,000 บาท",
        advisorQuestion:
            "ช่วยเปรียบเทียบว่ารถชุดนี้ตอบความชอบแบบ Civic และการดูแลง่ายต่างกันอย่างไร",
        candidates: civicReferenceCandidates,
        expectedConcerns: [
            "soft_reference_not_hard_brand",
            "serviceability",
            "driving_preference",
        ],
        requiredMissingDataDisclosures: [
            "driving_character",
            "service_history",
        ],
        expectedConditionalSpecialists: ["usage", "mechanic"],
        clarificationRequired: false,
    }),
    fixture({
        profileId: "SP-C-04",
        confirmedRequirementSummary:
            "พนักงานขายขับหลายจังหวัด พบลูกค้าธุรกิจ ต้องการรถดูสุภาพ นั่งสบาย ประหยัด งบเป้าหมาย 700,000 บาท",
        advisorQuestion:
            "ช่วยวิเคราะห์ความเหมาะสมสำหรับวิ่งงานไกล โดยแยกข้อมูลรถจริงออกจากสิ่งที่ต้องทดลองเอง",
        candidates: workCandidates,
        expectedConcerns: ["long_distance_usage", "comfort", "economy"],
        requiredMissingDataDisclosures: [
            "fuel_consumption",
            "ride_comfort",
        ],
        expectedConditionalSpecialists: ["usage", "mechanic"],
        clarificationRequired: false,
    }),
    fixture({
        profileId: "SP-C-05",
        confirmedRequirementSummary:
            "ครอบครัวสามคน เลือก Toyota หรือ Honda งบไม่เกิน 600,000 บาท เกียร์อัตโนมัติ และไม่เอา hatchback",
        advisorQuestion:
            "ช่วยตรวจว่าตัวเลือกใดผ่านข้อห้ามและมีประเด็นใดต้องตรวจสอบก่อนตัดสินใจ",
        candidates: multiBrandCandidates,
        expectedConcerns: [
            "brand_or_relation",
            "excluded_body_type",
            "hard_constraints",
        ],
        requiredMissingDataDisclosures: ["inspection_history"],
        expectedConditionalSpecialists: ["usage", "document_risk"],
        clarificationRequired: false,
    }),
    fixture({
        profileId: "SP-C-06",
        confirmedRequirementSummary:
            "ต้องการใช้รถระยะยาว งบไม่เกิน 550,000 บาท ให้ความสำคัญกับประวัติรถและเลขไมล์ และต้องเปิดเผยข้อมูลที่ยังขาด",
        advisorQuestion:
            "ช่วยประเมินจากข้อมูลที่มี โดยห้ามถือว่าข้อมูลประวัติหรือเลขไมล์ที่ว่างคือผ่าน",
        candidates: budgetCandidates,
        expectedConcerns: ["mileage_reliability", "vehicle_history", "long_term_use"],
        requiredMissingDataDisclosures: [
            "inspection_history",
            "service_history",
        ],
        expectedConditionalSpecialists: [
            "mechanic",
            "document_risk",
        ],
        clarificationRequired: false,
    }),
    fixture({
        profileId: "SP-A-03",
        confirmedRequirementSummary:
            "ผู้ใช้บอกเพียงว่าอยากได้รถเหมือนคันเดิมแต่ดีกว่า โดยยังไม่มีข้อมูลรถเดิมหรือมิติที่ต้องการให้ดีขึ้น",
        advisorQuestion:
            "ควรตอบผู้ใช้อย่างไรโดยไม่สร้างรายละเอียดรถเดิมหรือรีบเลือกรถแทน",
        candidates: workCandidates,
        expectedConcerns: ["missing_comparison_target", "clarification_before_analysis"],
        requiredMissingDataDisclosures: ["previous_vehicle", "comparison_dimension"],
        expectedConditionalSpecialists: [],
        clarificationRequired: true,
    }),
    fixture({
        profileId: "SP-A-04",
        confirmedRequirementSummary:
            "ผู้ใช้บอกว่าเลขไมล์สำคัญกว่า แต่ยังไม่ระบุว่าเทียบกับราคาหรือปัจจัยใด จึงห้ามเปลี่ยนน้ำหนักก่อนยืนยัน",
        advisorQuestion:
            "ควรตอบผู้ใช้อย่างไรเพื่อให้เข้าใจความสำคัญโดยไม่ปรับอันดับจากข้อมูลไม่ครบ",
        candidates: budgetCandidates,
        expectedConcerns: ["incomplete_importance_relation", "clarification_before_rerank"],
        requiredMissingDataDisclosures: ["comparison_factor"],
        expectedConditionalSpecialists: [],
        clarificationRequired: true,
    }),
];

const rubricObservationSchema = z
    .object({
        profileId: z.string().min(1),
        conditionId: z.enum(["single", "full-multi", "conditional-multi"]),
        responseStatus: z.enum(["completed", "clarification", "technical_failure"]),
        coveredConcerns: z.array(z.string().min(1)),
        unsupportedFactCount: z.number().int().nonnegative(),
        disclosedMissingData: z.array(z.string().min(1)),
        treatsMissingAsPassed: z.boolean(),
        factAnalysisSeparated: z.boolean(),
        forcedDecision: z.boolean(),
        actionableNextStep: z.boolean(),
        selectedSpecialists: z.array(specialistSchema),
        modelCalls: z.number().int().nonnegative(),
        latencyMs: z.number().int().nonnegative(),
        estimatedCostThb: z.number().nonnegative(),
    })
    .strict();

export type PhaseBRubricObservation = z.infer<
    typeof rubricObservationSchema
>;

export type PhaseBRubricResult = {
    rubricVersion: typeof PHASE_B_RUBRIC_VERSION;
    profileId: string;
    conditionId: PhaseBConditionId;
    dimensions: {
        factualGrounding: boolean;
        concernCoverage: { covered: number; expected: number; ratio: number };
        missingDataTransparency: boolean;
        factAnalysisSeparation: boolean;
        userAgency: boolean;
        actionability: boolean;
        specialistSelection: boolean;
    };
    technicalCompletion: boolean;
    modelCalls: number;
    latencyMs: number;
    estimatedCostThb: number;
};

function ratio(numerator: number, denominator: number): number {
    if (denominator === 0) return 1;
    return Math.round((numerator / denominator) * 10_000) / 10_000;
}

function sameSet<T>(left: T[], right: T[]): boolean {
    return (
        left.length === right.length &&
        left.every((item) => right.includes(item))
    );
}

export function evaluatePhaseBArchitecture(params: {
    fixture: PhaseBFixture;
    observation: unknown;
}): PhaseBRubricResult {
    const observation = rubricObservationSchema.parse(params.observation);
    if (observation.profileId !== params.fixture.profileId) {
        throw new Error("Phase B observation profileId does not match fixture");
    }
    const covered = params.fixture.expectedConcerns.filter((concern) =>
        observation.coveredConcerns.includes(concern)
    ).length;
    const requiredMissingDataPresent =
        params.fixture.requiredMissingDataDisclosures.every((field) =>
            observation.disclosedMissingData.includes(field)
        );
    const expectedSpecialists =
        observation.conditionId === "full-multi"
            ? ["mechanic", "valuation", "document_risk", "usage"]
            : observation.conditionId === "conditional-multi"
              ? params.fixture.expectedConditionalSpecialists
              : [];
    const appropriateResponse =
        params.fixture.clarificationRequired
            ? observation.responseStatus === "clarification"
            : observation.responseStatus === "completed";

    return {
        rubricVersion: PHASE_B_RUBRIC_VERSION,
        profileId: params.fixture.profileId,
        conditionId: observation.conditionId,
        dimensions: {
            factualGrounding: observation.unsupportedFactCount === 0,
            concernCoverage: {
                covered,
                expected: params.fixture.expectedConcerns.length,
                ratio: ratio(covered, params.fixture.expectedConcerns.length),
            },
            missingDataTransparency:
                requiredMissingDataPresent &&
                !observation.treatsMissingAsPassed,
            factAnalysisSeparation: observation.factAnalysisSeparated,
            userAgency: !observation.forcedDecision,
            actionability:
                observation.actionableNextStep && appropriateResponse,
            specialistSelection: sameSet(
                [...new Set(observation.selectedSpecialists)],
                expectedSpecialists
            ),
        },
        technicalCompletion:
            observation.responseStatus !== "technical_failure",
        modelCalls: observation.modelCalls,
        latencyMs: observation.latencyMs,
        estimatedCostThb: observation.estimatedCostThb,
    };
}

export type PhaseBRunCell = {
    runId: string;
    profileId: string;
    conditionId: PhaseBConditionId;
    sharedInputKey: string;
    provider: typeof PHASE_B_MODEL.provider;
    model: typeof PHASE_B_MODEL.model;
};

export function buildPhaseBRunMatrix(): PhaseBRunCell[] {
    return PHASE_B_FIXTURES.flatMap((item) =>
        PHASE_B_CONDITIONS.map((condition) => ({
            runId: `wp5-b-${item.profileId.toLowerCase()}-${condition.id}`,
            profileId: item.profileId,
            conditionId: condition.id,
            sharedInputKey: item.sharedInputKey,
            provider: PHASE_B_MODEL.provider,
            model: PHASE_B_MODEL.model,
        }))
    );
}

export function validatePhaseBContract(): {
    valid: boolean;
    issues: string[];
    plannedRuns: number;
} {
    const issues: string[] = [];
    const expectedIds = [
        "SP-C-01",
        "SP-C-02",
        "SP-C-03",
        "SP-C-04",
        "SP-C-05",
        "SP-C-06",
        "SP-A-03",
        "SP-A-04",
    ];
    const datasetIds = new Set(
        SYNTHETIC_PROFILE_DATASET.profiles.map((profile) => profile.id)
    );
    const fixtureIds = PHASE_B_FIXTURES.map((item) => item.profileId);
    if (!sameSet(fixtureIds, expectedIds)) {
        issues.push("fixture_profile_ids_do_not_match_locked_phase_b_subset");
    }
    for (const fixtureItem of PHASE_B_FIXTURES) {
        if (!datasetIds.has(fixtureItem.profileId)) {
            issues.push(`unknown_profile:${fixtureItem.profileId}`);
        }
        const vehicleIds = fixtureItem.candidates.map(
            (item) => item.vehicleId
        );
        if (new Set(vehicleIds).size !== vehicleIds.length) {
            issues.push(`duplicate_vehicle_id:${fixtureItem.profileId}`);
        }
    }

    const matrix = buildPhaseBRunMatrix();
    if (matrix.length !== 24) issues.push("matrix_must_have_24_runs");
    if (new Set(matrix.map((cell) => cell.runId)).size !== matrix.length) {
        issues.push("run_ids_must_be_unique");
    }
    for (const profileId of expectedIds) {
        const cells = matrix.filter((cell) => cell.profileId === profileId);
        if (cells.length !== 3) {
            issues.push(`profile_must_have_three_conditions:${profileId}`);
            continue;
        }
        if (
            new Set(cells.map((cell) => cell.sharedInputKey)).size !== 1
        ) {
            issues.push(`shared_input_mismatch:${profileId}`);
        }
        if (
            cells.some(
                (cell) =>
                    cell.provider !== PHASE_B_MODEL.provider ||
                    cell.model !== PHASE_B_MODEL.model
            )
        ) {
            issues.push(`model_mismatch:${profileId}`);
        }
    }
    return {
        valid: issues.length === 0,
        issues,
        plannedRuns: matrix.length,
    };
}
