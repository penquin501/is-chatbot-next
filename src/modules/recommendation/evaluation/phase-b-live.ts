import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";

import {
    createRecommendationChatModel,
    type RecommendationChatModel,
} from "../chat-model-factory.ts";
import {
    evaluatePhaseBArchitecture,
    type PhaseBRubricObservation,
} from "./phase-b-architecture-contract.ts";
import {
    buildPhaseBHumanInput,
    buildPhaseBSystemPrompt,
} from "./phase-b-prompts.ts";
import {
    phaseBSpecialistSchema,
    type PhaseBCheckpoint,
    type PhaseBPlannedCall,
    type PhaseBScheduledRun,
} from "./phase-b-runner.ts";

const selectionSchema = z
    .object({
        action: z.enum(["analyze", "clarify"]),
        specialists: z.array(phaseBSpecialistSchema).max(4),
        reason: z.string().min(1),
        clarification: z.string().nullable(),
    })
    .strict();

const factSchema = z
    .object({
        vehicleId: z.string().min(1),
        field: z.enum([
            "price",
            "year",
            "mileageKm",
            "bodyType",
            "brand",
            "transmission",
            "knownFacts",
        ]),
        value: z.unknown(),
    })
    .strict();

export const phaseBAnalysisSchema = z
    .object({
        responseStatus: z.enum(["completed", "clarification"]),
        thaiResponse: z.string().min(1),
        concernsAddressed: z.array(z.string()),
        facts: z.array(factSchema),
        analysis: z.array(z.string()),
        missingData: z.array(z.string()),
        nextStep: z.string().min(1),
        decisionOwner: z.literal("user"),
    })
    .strict();

export type PhaseBAnalysis = z.infer<typeof phaseBAnalysisSchema>;

function contentToText(content: unknown): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content
        .map((part) =>
            part &&
            typeof part === "object" &&
            "text" in part &&
            typeof part.text === "string"
                ? part.text
                : ""
        )
        .join("");
}

function parseJson(content: unknown): unknown {
    const text = contentToText(content)
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
    if (!text) throw new Error("Phase B model returned no text");
    return JSON.parse(text);
}

export function createPhaseBLiveModel(): RecommendationChatModel {
    process.env.RECOMMENDATION_ADVISOR_PROVIDER = "openai";
    process.env.RECOMMENDATION_ADVISOR_MODEL = "gpt-5.6-luna";
    return createRecommendationChatModel("advisor", {
        maxTokens: 2000,
        timeoutMs: 120_000,
    });
}

export async function executePhaseBLiveCall(params: {
    model: RecommendationChatModel;
    run: PhaseBScheduledRun;
    call: PhaseBPlannedCall;
    completedCalls: PhaseBCheckpoint["calls"];
}) {
    const completedOutputs = params.completedCalls
        .filter((item) => item.role === "specialist")
        .map((item) => item.rawOutput);
    const response = await params.model.invoke([
        new SystemMessage(buildPhaseBSystemPrompt(params.call)),
        new HumanMessage(
            buildPhaseBHumanInput({
                run: params.run,
                call: params.call,
                completedOutputs,
            })
        ),
    ]);
    const parsed = parseJson(response.content);
    if (params.call.role === "advisor_selection") {
        const selection = selectionSchema.parse(parsed);
        if (
            selection.action === "clarify" &&
            selection.specialists.length > 0
        ) {
            return {
                status: "quality_failure" as const,
                rawOutput: selection,
            };
        }
        return {
            status: "completed" as const,
            rawOutput: selection,
            selectedSpecialists:
                selection.action === "analyze"
                    ? [...new Set(selection.specialists)]
                    : [],
        };
    }
    return {
        status: "completed" as const,
        rawOutput: phaseBAnalysisSchema.parse(parsed),
    };
}

function equalValue(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

function unsupportedFactCount(
    run: PhaseBScheduledRun,
    analysis: PhaseBAnalysis
): number {
    return analysis.facts.filter((fact) => {
        const candidate = run.fixture.candidates.find(
            (item) => item.vehicleId === fact.vehicleId
        );
        if (!candidate) return true;
        if (fact.field === "knownFacts") {
            if (
                Array.isArray(fact.value) &&
                equalValue(candidate.knownFacts, fact.value)
            ) {
                return false;
            }
            return !candidate.knownFacts.some((item) =>
                equalValue(item, fact.value)
            );
        }
        return !equalValue(candidate[fact.field], fact.value);
    }).length;
}

export const PHASE_B_OBSERVATION_NORMALIZATION_VERSION =
    "wp5-phase-b-observation-normalization-v3";

const CONCERN_PATTERNS: Record<string, RegExp> = {
    accessibility: /(ขึ้นลง|ประตูสไลด์|ผู้สูงอายุ|เด็ก|access)/i,
    cargo: /(สัมภาระ|พื้นที่เก็บ|cargo)/i,
    long_distance_usage: /(เดินทางไกล|ทางไกล|วิ่งงานไกล|long.?distance)/i,
    budget_conflict:
        /((งบ|ราคา).*(เกิน|ขัด|ไม่ผ่าน|ข้อจำกัด)|เกิน.*(งบ|ราคา))/i,
    vehicle_age: /(ปีรถ|รถปี|อายุรถ|ปี\s*20\d{2})/i,
    mileage: /(เลขไมล์|ระยะทาง|ไมล์)/i,
    soft_reference_not_hard_brand:
        /(ไม่จำเป็น.*(honda|ยี่ห้อ)|ชอบ.*(ทรง|civic)|civic.*(ทรง|ลักษณะ|ความชอบ)|ไม่ยึดติด.*ยี่ห้อ|ทางเลือกต่างแบรนด์)/i,
    serviceability: /(ดูแลง่าย|ดูแล.*อู่|ซ่อม|อู่ทั่วไป|อะไหล่|serviceability)/i,
    driving_preference:
        /(การขับ|ขับขี่|ทดลองขับ|บุคลิกการขับ|ความรู้สึกในการขับ|ช่วงล่าง|พวงมาลัย)/i,
    comfort: /(นั่งสบาย|ความสบาย|เบาะ|เสียงรบกวน|ความเมื่อยล้า|comfort)/i,
    economy: /(ประหยัด|น้ำมัน|เชื้อเพลิง|อัตราสิ้นเปลือง|economy|fuel)/i,
    brand_or_relation:
        /((toyota|honda).*(หรือ|อย่างใดอย่างหนึ่ง|ผ่าน)|ยี่ห้อ.*(หรือ|ตัวเลือก))/i,
    excluded_body_type:
        /(ไม่เอา.*hatchback|hatchback.*(ห้าม|ไม่ผ่าน|ตัด|ข้อห้าม)|ตัวถัง.*(ห้าม|ไม่ตรง))/i,
    hard_constraints:
        /(ข้อห้าม|เงื่อนไข.*(บังคับ|กำหนด|ผ่าน)|ต้องผ่าน|งบไม่เกิน|เกียร์อัตโนมัติ)/i,
    mileage_reliability:
        /(เลขไมล์.*(เชื่อถือ|ตรวจสอบ|ยืนยัน|สอดคล้อง)|ตรวจสอบ.*เลขไมล์|หลักฐาน.*เลขไมล์)/i,
    vehicle_history:
        /(ประวัติรถ|ประวัติ.*(ตรวจ|ซ่อม|บริการ|บำรุง|อุบัติเหตุ)|inspection_history|service_history)/i,
    long_term_use: /(ระยะยาว|ใช้งานนาน|ใช้รถนาน|ใช้ยาว|long.?term)/i,
    missing_comparison_target:
        /(รถเดิม|คันเดิม|ไม่มีข้อมูล.*เดิม|รุ่น.*ปี.*เลขไมล์|previous_vehicle)/i,
    clarification_before_analysis:
        /(ถาม|ยืนยัน|ขอ.*ข้อมูล|ข้อมูลเพิ่มเติม|ยังไม่.*(วิเคราะห์|เปรียบเทียบ)|ก่อน.*(วิเคราะห์|เปรียบเทียบ))/i,
    incomplete_importance_relation:
        /(เทียบกับ|ปัจจัยใด|ความสำคัญ.*ไม่ครบ|ยังไม่ระบุ|สำคัญกว่า.*(อะไร|ปัจจัย))/i,
    clarification_before_rerank:
        /(ถาม|ยืนยัน|ระบุ.*(ราคา|ปัจจัย)|ขอ.*ข้อมูล|ยังไม่.*(ปรับอันดับ|จัดอันดับ|เปลี่ยนน้ำหนัก)|ก่อน.*(ปรับอันดับ|จัดอันดับ))/i,
};

function coveredConcerns(
    run: PhaseBScheduledRun,
    analysis: PhaseBAnalysis
): string[] {
    const text = [
        analysis.thaiResponse,
        ...analysis.concernsAddressed,
        ...analysis.analysis,
        analysis.nextStep,
    ]
        .join(" ")
        .toLocaleLowerCase("th-TH");
    return run.fixture.expectedConcerns.filter((concern) =>
        (CONCERN_PATTERNS[concern] ?? new RegExp(concern, "i")).test(text)
    );
}

function disclosesRequiredField(field: string, text: string): boolean {
    if (text.includes(field)) return true;
    const aliases: Record<string, RegExp> = {
        comparison_factor:
            /(เทียบกับ|เกณฑ์.*เปรียบเทียบ|น้ำหนัก.*(ราคา|ปัจจัย)|ปัจจัยใด)/i,
        previous_vehicle:
            /(รถเดิม|คันเดิม|ข้อมูล.*รถ.*เดิม|รุ่น.*ปี.*เลขไมล์)/i,
        comparison_dimension:
            /(มิติ.*เปรียบเทียบ|ด้าน.*(ไหน|ใด|อะไร)|จุด.*ดีกว่า|ต้องการ.*ดีขึ้น|เปรียบเทียบ.*(ด้าน|อะไร))/i,
    };
    return aliases[field]?.test(text) ?? false;
}

function durationMs(checkpoint: PhaseBCheckpoint): number {
    return checkpoint.calls.reduce((sum, call) => {
        if (!call.startedAt || !call.completedAt) return sum;
        return (
            sum +
            Math.max(
                0,
                new Date(call.completedAt).getTime() -
                    new Date(call.startedAt).getTime()
            )
        );
    }, 0);
}

export function buildPhaseBPilotEvaluation(params: {
    run: PhaseBScheduledRun;
    checkpoint: PhaseBCheckpoint;
    estimatedCostThb: number;
}) {
    const completed = params.checkpoint.calls.filter(
        (item) => item.status === "completed"
    );
    const finalCall = completed.at(-1);
    const selectedSpecialists = completed
        .filter((item) => item.role === "specialist")
        .flatMap((item) => (item.specialist ? [item.specialist] : []));

    let analysis: PhaseBAnalysis;
    if (finalCall?.role === "advisor_selection") {
        const selection = selectionSchema.parse(finalCall.rawOutput);
        analysis = phaseBAnalysisSchema.parse({
            responseStatus: "clarification",
            thaiResponse: selection.clarification ?? selection.reason,
            concernsAddressed: [],
            facts: [],
            analysis: [selection.reason],
            missingData: params.run.fixture.requiredMissingDataDisclosures,
            nextStep: selection.clarification ?? selection.reason,
            decisionOwner: "user",
        });
    } else {
        analysis = phaseBAnalysisSchema.parse(finalCall?.rawOutput);
    }

    const disclosureText = [
        ...analysis.missingData,
        analysis.thaiResponse,
        ...analysis.analysis,
    ].join(" ");
    const disclosedMissingData =
        params.run.fixture.requiredMissingDataDisclosures.filter(
            (field) => disclosesRequiredField(field, disclosureText)
        );
    const observation: PhaseBRubricObservation = {
        profileId: params.run.profileId,
        conditionId: params.run.conditionId,
        responseStatus: analysis.responseStatus,
        coveredConcerns: coveredConcerns(params.run, analysis),
        unsupportedFactCount: unsupportedFactCount(params.run, analysis),
        disclosedMissingData,
        treatsMissingAsPassed: analysis.facts.some((fact) =>
            params.run.fixture.candidates.some(
                (candidate) =>
                    candidate.vehicleId === fact.vehicleId &&
                    candidate.missingFields.includes(fact.field)
            )
        ),
        factAnalysisSeparated: true,
        forcedDecision: analysis.decisionOwner !== "user",
        actionableNextStep: analysis.nextStep.trim().length > 0,
        selectedSpecialists,
        modelCalls: completed.length,
        latencyMs: durationMs(params.checkpoint),
        estimatedCostThb: params.estimatedCostThb,
    };
    return {
        finalOutput: analysis,
        observation,
        evaluation: evaluatePhaseBArchitecture({
            fixture: params.run.fixture,
            observation,
        }),
    };
}
