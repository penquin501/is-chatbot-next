import { HumanMessage, SystemMessage } from "@langchain/core/messages";

import {
    SPECIALIST_ANALYSIS_PROMPT_VERSION,
    SPECIALIST_COMMON_RULES,
} from "../../../lib/recommendation/specialist-analysis-prompt.ts";
import type { AdvisorSpecialist } from "../../../schema/recommendation-profile.schema.ts";
import {
    type AdvisorCandidateContext,
    type SpecialistAnalysis,
    type SpecialistRunResult,
    validateSpecialistAnalysis,
} from "./specialist-contract.ts";
import { SPECIALIST_PERSONAS } from "./specialist-personas.ts";
import { createRecommendationChatModel } from "../chat-model-factory.ts";

type SpecialistModel = {
    invoke(messages: Array<SystemMessage | HumanMessage>): Promise<{
        content: unknown;
    }>;
};

export type SpecialistExecutorDependencies = {
    createModel?: (specialist: AdvisorSpecialist) => SpecialistModel;
    nowMs?: () => number;
};

function defaultModel(): SpecialistModel {
    return createRecommendationChatModel("advisor", {
        temperature: 0.2,
        // Top-5 advice contains five grounded findings plus trade-offs/actions.
        // 1,400 tokens regularly truncated Qwen3 JSON before its closing brace.
        maxTokens: 2800,
        timeoutMs: 150_000,
    });
}

function fallbackSpecialistAnalysis(
    specialist: AdvisorSpecialist,
    candidates: AdvisorCandidateContext["candidates"]
): SpecialistAnalysis {
    const persona = SPECIALIST_PERSONAS[specialist];
    const vehicleFindings = candidates.map((candidate) => {
        const knownFacts = [
            candidate.title,
            candidate.year !== null ? `ปีรถ ${candidate.year}` : null,
            candidate.mileageKm !== null
                ? `เลขไมล์ ${candidate.mileageKm.toLocaleString("th-TH")} กม.`
                : null,
            candidate.price !== null
                ? `ราคา ${candidate.price.toLocaleString("th-TH")} บาท`
                : null,
        ].filter(Boolean);
        const evidenceFields = [
            candidate.title !== null ? "brand" : null,
            candidate.year !== null ? "year" : null,
            candidate.mileageKm !== null ? "mileageKm" : null,
            candidate.price !== null ? "price" : null,
        ].filter((field): field is "brand" | "year" | "mileageKm" | "price" =>
            field !== null
        );
        return {
            vehicleId: candidate.carId,
            observation:
                `${knownFacts.join(" · ")} ข้อมูลด้าน${persona.name}จากคำตอบก่อนหน้านี้ยังไม่ครบ จึงควรตรวจสอบรถคันนี้เพิ่มเติม`,
            evidenceFields,
            kind: "needs_verification" as const,
            tradeoff: null,
            nextStep: `ตรวจสอบรถคันนี้ด้าน${persona.name}ด้วยข้อมูลจริงก่อนตัดสินใจ`,
        };
    });

    return {
        overview: `คำแนะนำด้าน${persona.name}ยังสร้างได้ไม่ครบ จึงแสดงข้อมูลตั้งต้นและจุดที่ควรตรวจสอบของรถทุกคันให้ครบก่อน`,
        vehicleFindings,
        missingData: [],
        followUpSuggestion: "หากต้องการ สามารถขอให้วิเคราะห์ด้านนี้อีกครั้งได้ครับ",
    };
}

async function runOne(params: {
    specialist: AdvisorSpecialist;
    context: AdvisorCandidateContext;
    question: string | null;
    dependencies: SpecialistExecutorDependencies;
}): Promise<SpecialistRunResult> {
    const nowMs = params.dependencies.nowMs ?? Date.now;
    const startedAt = nowMs();
    try {
        const persona = SPECIALIST_PERSONAS[params.specialist];
        const model =
            params.dependencies.createModel?.(params.specialist) ??
            defaultModel();
        const response = await model.invoke([
            new SystemMessage(
                `${persona.scope}\n\n${SPECIALIST_COMMON_RULES}`
            ),
            new HumanMessage(
                JSON.stringify({
                    userQuestion: params.question,
                    confirmedRequirementSummary:
                        params.context.profileSummary,
                    searchId: params.context.searchId,
                    candidates: params.context.candidates,
                })
            ),
        ]);
        const analysis = validateSpecialistAnalysis({
            content: response.content,
            candidates: params.context.candidates,
        });
        if (!analysis) {
            return {
                specialist: params.specialist,
                status: "completed",
                analysis: fallbackSpecialistAnalysis(
                    params.specialist,
                    params.context.candidates
                ),
                latencyMs: Math.max(0, nowMs() - startedAt),
                promptVersion: SPECIALIST_ANALYSIS_PROMPT_VERSION,
                errorCode: "incomplete_specialist_output_fallback",
                publicMessage: null,
            };
        }
        const insufficient =
            analysis.vehicleFindings.length === 0 &&
            analysis.missingData.length > 0;
        return {
            specialist: params.specialist,
            status: insufficient ? "insufficient_data" : "completed",
            analysis,
            latencyMs: Math.max(0, nowMs() - startedAt),
            promptVersion: SPECIALIST_ANALYSIS_PROMPT_VERSION,
            errorCode: null,
            publicMessage: insufficient
                ? "ข้อมูลยังไม่เพียงพอสำหรับประเมินด้านนี้"
                : null,
        };
    } catch (error) {
        console.error(`specialist ${params.specialist} failed:`, error);
        return {
            specialist: params.specialist,
            status: "failed",
            analysis: null,
            latencyMs: Math.max(0, nowMs() - startedAt),
            promptVersion: SPECIALIST_ANALYSIS_PROMPT_VERSION,
            errorCode: "specialist_unavailable",
            publicMessage:
                "ยังวิเคราะห์ส่วนนี้ไม่ได้ในขณะนี้ สามารถลองเฉพาะด้านนี้อีกครั้งได้",
        };
    }
}

export async function executeSpecialists(params: {
    specialists: AdvisorSpecialist[];
    context: AdvisorCandidateContext;
    question: string | null;
    dependencies?: SpecialistExecutorDependencies;
}): Promise<SpecialistRunResult[]> {
    const unique = [...new Set(params.specialists)];
    return Promise.all(
        unique.map((specialist) =>
            runOne({
                specialist,
                context: params.context,
                question: params.question,
                dependencies: params.dependencies ?? {},
            })
        )
    );
}
