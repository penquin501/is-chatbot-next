import {
    PHASE_B_CONDITIONS,
    PHASE_B_FIXTURES,
    PHASE_B_RUBRIC_VERSION,
    type PhaseBConditionId,
} from "./phase-b-architecture-contract.ts";

export const PHASE_B_AGGREGATE_VERSION = "wp5-phase-b-aggregate-v1";

const BOOLEAN_DIMENSIONS = [
    "factualGrounding",
    "missingDataTransparency",
    "factAnalysisSeparation",
    "userAgency",
    "actionability",
    "specialistSelection",
] as const;

export const PHASE_B_DIMENSION_LABELS = {
    concernCoverage: "ครอบคลุมประเด็นสำคัญ",
    factualGrounding: "อ้างอิงข้อมูลรถที่มี",
    missingDataTransparency: "เปิดเผยข้อมูลที่ยังขาด",
    factAnalysisSeparation: "แยกข้อเท็จจริงและการวิเคราะห์",
    userAgency: "ให้ผู้ใช้เป็นผู้ตัดสินใจ",
    actionability: "มีขั้นตอนถัดไปที่ทำได้",
    specialistSelection: "เลือกผู้เชี่ยวชาญตรงชุดที่กำหนด",
} as const;

type BooleanDimension = (typeof BOOLEAN_DIMENSIONS)[number];
type DimensionId = "concernCoverage" | BooleanDimension;

type StoredResult = {
    profileId: string;
    conditionId: PhaseBConditionId;
    evaluation: {
        rubricVersion: string;
        technicalCompletion: boolean;
        modelCalls: number;
        latencyMs: number;
        estimatedCostThb: number;
        dimensions: {
            concernCoverage: { ratio: number };
        } & Record<BooleanDimension, boolean>;
    };
    observation: {
        selectedSpecialists: string[];
    };
};

export type PhaseBStoredSummary = {
    experimentId: string;
    completedConversations: number;
    plannedConversations: number;
    modelCalls: number;
    totalCostThb: number;
    hardLimitThb: number;
    reEvaluatedAt: string;
    providerRerun: boolean;
    results: StoredResult[];
};

function round(value: number, digits = 6): number {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
}

function passesResponseQuality(result: StoredResult): boolean {
    const dimensions = result.evaluation.dimensions;
    return (
        dimensions.concernCoverage.ratio === 1 &&
        dimensions.factualGrounding &&
        dimensions.missingDataTransparency &&
        dimensions.factAnalysisSeparation &&
        dimensions.userAgency &&
        dimensions.actionability
    );
}

function passesEveryDimension(result: StoredResult): boolean {
    return (
        result.evaluation.technicalCompletion &&
        passesResponseQuality(result) &&
        result.evaluation.dimensions.specialistSelection
    );
}

function reduction(reference: number, value: number): number {
    if (reference === 0) return 0;
    return round(((reference - value) / reference) * 100, 4);
}

export function aggregatePhaseBResult(summary: PhaseBStoredSummary) {
    if (
        summary.results.length !== 24 ||
        summary.completedConversations !== 24 ||
        summary.plannedConversations !== 24
    ) {
        throw new Error("Phase B aggregate requires the locked 24-cell result");
    }
    if (summary.providerRerun) {
        throw new Error("Phase B B5 must use the provider-free v3 re-evaluation");
    }
    if (
        summary.results.some(
            (result) => result.evaluation.rubricVersion !== PHASE_B_RUBRIC_VERSION
        )
    ) {
        throw new Error("Phase B rubric version does not match the locked contract");
    }

    const dimensionIds: DimensionId[] = [
        "concernCoverage",
        ...BOOLEAN_DIMENSIONS,
    ];
    const conditions = PHASE_B_CONDITIONS.map((condition) => {
        const rows = summary.results.filter(
            (result) => result.conditionId === condition.id
        );
        if (rows.length !== 8) {
            throw new Error(`Phase B condition ${condition.id} must have 8 cells`);
        }
        return {
            id: condition.id,
            label: condition.label,
            conversations: rows.length,
            technicalCompleted: rows.filter(
                (result) => result.evaluation.technicalCompletion
            ).length,
            responseQualityPassed: rows.filter(passesResponseQuality).length,
            allDimensionsPassed: rows.filter(passesEveryDimension).length,
            modelCalls: rows.reduce(
                (sum, result) => sum + result.evaluation.modelCalls,
                0
            ),
            latencyMs: rows.reduce(
                (sum, result) => sum + result.evaluation.latencyMs,
                0
            ),
            costThb: round(
                rows.reduce(
                    (sum, result) => sum + result.evaluation.estimatedCostThb,
                    0
                )
            ),
            dimensions: dimensionIds.map((dimensionId) => ({
                id: dimensionId,
                label: PHASE_B_DIMENSION_LABELS[dimensionId],
                passed: rows.filter((result) =>
                    dimensionId === "concernCoverage"
                        ? result.evaluation.dimensions.concernCoverage.ratio === 1
                        : result.evaluation.dimensions[dimensionId]
                ).length,
                total: rows.length,
            })),
        };
    });
    const full = conditions.find((item) => item.id === "full-multi");
    const conditional = conditions.find(
        (item) => item.id === "conditional-multi"
    );
    if (!full || !conditional) {
        throw new Error("Phase B comparison conditions are incomplete");
    }

    const specialistSelectionFindings = summary.results
        .filter(
            (result) =>
                result.conditionId === "conditional-multi" &&
                !result.evaluation.dimensions.specialistSelection
        )
        .map((result) => {
            const fixture = PHASE_B_FIXTURES.find(
                (item) => item.profileId === result.profileId
            );
            if (!fixture) {
                throw new Error(`Unknown Phase B profile ${result.profileId}`);
            }
            return {
                profileId: result.profileId,
                selected: result.observation.selectedSpecialists,
                expected: fixture.expectedConditionalSpecialists,
            };
        });

    return {
        schemaVersion: PHASE_B_AGGREGATE_VERSION,
        sourceExperimentId: summary.experimentId,
        sourceArtifact: "summary-re-evaluated-v3.json",
        sourceReEvaluatedAt: summary.reEvaluatedAt,
        providerRerun: summary.providerRerun,
        rubricVersion: PHASE_B_RUBRIC_VERSION,
        plannedConversations: summary.plannedConversations,
        completedConversations: summary.completedConversations,
        allDimensionsPassed: summary.results.filter(passesEveryDimension).length,
        responseQualityPassed: summary.results.filter(passesResponseQuality).length,
        technicalCompleted: summary.results.filter(
            (result) => result.evaluation.technicalCompletion
        ).length,
        modelCalls: summary.modelCalls,
        totalCostThb: round(summary.totalCostThb),
        hardLimitThb: summary.hardLimitThb,
        conditions,
        conditionalVsFull: {
            responseQualityRetentionPercent: round(
                (conditional.responseQualityPassed /
                    full.responseQualityPassed) *
                    100,
                2
            ),
            allDimensionsRetentionPercent: round(
                (conditional.allDimensionsPassed /
                    full.allDimensionsPassed) *
                    100,
                2
            ),
            modelCallReductionPercent: reduction(
                full.modelCalls,
                conditional.modelCalls
            ),
            costReductionPercent: reduction(full.costThb, conditional.costThb),
            latencyReductionPercent: reduction(
                full.latencyMs,
                conditional.latencyMs
            ),
        },
        specialistSelectionFindings,
        limitations: [
            "ผลมาจาก synthetic profiles 8 โปรไฟล์ ไม่ใช่ผู้ใช้จริง",
            "เวลารวมเป็นผลบวกของแต่ละ call และไม่ได้แทนเวลาที่ผู้ใช้รอเมื่อระบบทำงานขนาน",
            "ไม่สร้างคะแนนถ่วงน้ำหนักรวมหรือประกาศ architecture ผู้ชนะ",
            "การเลือกผู้เชี่ยวชาญเกินชุดที่ล็อกถือว่าไม่ผ่าน specialist selection แม้คุณภาพคำตอบผ่าน",
        ],
    } as const;
}

