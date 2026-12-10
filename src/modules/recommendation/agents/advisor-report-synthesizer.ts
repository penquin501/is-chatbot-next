import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";

import {
    ADVISOR_SYNTHESIS_PROMPT,
} from "../../../lib/recommendation/advisor-synthesis-prompt.ts";
import {
    ADVISOR_OVERVIEW_PROMPT,
} from "../../../lib/recommendation/advisor-overview-prompt.ts";
import type {
    AdvisorReportSynthesis,
    AdvisorSpecialist,
    AdvisorSpecialistReport,
    CandidateFactSnapshot,
} from "../../../schema/recommendation-profile.schema.ts";
import { SPECIALIST_PERSONAS } from "./specialist-personas.ts";
import { sanitizeUserFacingText } from "./specialist-contract.ts";
import { createRecommendationChatModel } from "../chat-model-factory.ts";

const synthesisSchema = z
    .object({
        introduction: z.string().min(1).max(1800),
        sections: z
            .array(
                z
                    .object({
                        specialist: z.enum([
                            "mechanic",
                            "valuation",
                            "document_risk",
                            "usage",
                        ]),
                        title: z.string().min(1).max(120),
                        summary: z.string().min(1).max(700),
                        content: z.string().min(1).max(3500),
                    })
                    .strict()
            )
            .max(4),
        disagreements: z.array(z.string().min(1).max(800)).max(10),
        missingData: z.array(z.string().min(1).max(800)).max(20),
        conclusion: z.string().min(1).max(1800),
    })
    .strict();

const overviewSchema = z.object({
    overview: z.string().min(1).max(2500),
    tradeoffs: z.array(z.string().min(1).max(700)).max(8),
    verificationItems: z.array(z.string().min(1).max(500)).max(12),
    nextStep: z.string().min(1).max(900),
}).strict();

type SynthesisModel = {
    invoke(messages: Array<SystemMessage | HumanMessage>): Promise<{
        content: unknown;
    }>;
};

function extractJson(content: unknown): unknown {
    if (typeof content !== "string") return null;
    const text = content
        .trim()
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
    try {
        return JSON.parse(text);
    } catch {
        const start = text.indexOf("{");
        const end = text.lastIndexOf("}");
        if (start < 0 || end <= start) return null;
        try {
            return JSON.parse(text.slice(start, end + 1));
        } catch {
            return null;
        }
    }
}

function fallbackSectionContent(
    result: AdvisorSpecialistReport
): string {
    if (!result.analysis) return "";
    const advice = result.analysis.vehicleFindings.flatMap((finding) => [
        finding.kind === "analysis" ? finding.observation : null,
        finding.tradeoff ? `ข้อแลกเปลี่ยน: ${finding.tradeoff}` : null,
        finding.nextStep ? `สิ่งที่ควรทำต่อ: ${finding.nextStep}` : null,
    ]);
    return [result.analysis.overview, ...advice, result.analysis.followUpSuggestion]
        .filter(Boolean)
        .join("\n")
        .slice(0, 3500);
}

function fallbackSummary(result: AdvisorSpecialistReport): string {
    return (
        result.analysis?.overview ||
        "ยังไม่มีคำแนะนำจากผู้เชี่ยวชาญด้านนี้"
    ).slice(0, 700);
}

function containsForcedDecision(text: string): boolean {
    return /(ต้องเลือก|ต้องซื้อ|ควรซื้อ|เลือกคันนี้|ซื้อคันนี้|ดีที่สุด|เหมาะที่สุด|คุ้มที่สุด|ผู้ชนะ|ฟันธง)/i.test(
        text
    );
}

function overviewFallback(candidates: CandidateFactSnapshot[]): AdvisorReportSynthesis {
    const names = candidates.map((candidate) =>
        candidate.title || [candidate.brand, candidate.model].filter(Boolean).join(" ")
    ).filter(Boolean);
    return {
        introduction: names.length > 0
            ? `รถอันดับต้นที่นำมาเปรียบเทียบครั้งนี้ ได้แก่ ${names.join(" · ")} แต่ละคันมีราคา ปีรถ และเลขไมล์ต่างกัน จึงควรเลือกจากปัจจัยที่ให้ความสำคัญมากที่สุด`
            : "รถชุดนี้ได้รับการจัดอันดับตามความต้องการที่ยืนยันไว้ สามารถพิจารณาความต่างของแต่ละคันก่อนเลือกดูรายละเอียดเพิ่ม",
        sections: [],
        disagreements: [],
        missingData: [],
        conclusion: "เลือกขอคำแนะนำเฉพาะด้านได้เมื่อต้องการเจาะลึกเรื่องสภาพรถ ความคุ้มค่า เอกสาร หรือการใช้งานจริง",
        usedFallback: true,
    };
}

export async function generateAdvisorOverview(params: {
    candidates: CandidateFactSnapshot[];
    profileSummary: string;
    question: string | null;
    createModel?: () => SynthesisModel;
}): Promise<AdvisorReportSynthesis> {
    const fallbackValue = overviewFallback(params.candidates);
    try {
        const model = params.createModel?.() ?? createRecommendationChatModel("advisor", {
            temperature: 0.2,
            maxTokens: 1800,
            timeoutMs: 150_000,
        });
        const response = await model.invoke([
            new SystemMessage(ADVISOR_OVERVIEW_PROMPT),
            new HumanMessage(JSON.stringify({
                userQuestion: params.question,
                confirmedRequirementSummary: params.profileSummary,
                rankedCandidates: params.candidates,
            })),
        ]);
        const parsed = overviewSchema.safeParse(extractJson(response.content));
        if (!parsed.success) return fallbackValue;
        const allText = [parsed.data.overview, ...parsed.data.tradeoffs,
            ...parsed.data.verificationItems, parsed.data.nextStep].join("\n");
        const canonicalTitles = params.candidates
            .map((candidate) => candidate.title)
            .filter((title): title is string => Boolean(title));
        const includesEveryCanonicalTitle = canonicalTitles.every((title) =>
            parsed.data.overview.includes(title)
        );
        if (containsForcedDecision(allText) || !includesEveryCanonicalTitle) {
            return fallbackValue;
        }
        return {
            introduction: sanitizeUserFacingText(parsed.data.overview),
            sections: [],
            disagreements: parsed.data.tradeoffs.map(sanitizeUserFacingText),
            missingData: parsed.data.verificationItems.map(sanitizeUserFacingText),
            conclusion: sanitizeUserFacingText(parsed.data.nextStep),
            usedFallback: false,
        };
    } catch (error) {
        console.error("advisor overview failed:", error);
        return fallbackValue;
    }
}

export function mergeSpecialistSynthesis(params: {
    synthesis: AdvisorReportSynthesis;
    results: AdvisorSpecialistReport[];
}): AdvisorReportSynthesis {
    const sections = params.results.filter((result) => result.analysis).map((result) => ({
        specialist: result.specialist,
        title: SPECIALIST_PERSONAS[result.specialist].name,
        summary: fallbackSummary(result),
        content: fallbackSectionContent(result),
    }));
    return {
        ...params.synthesis,
        sections,
        missingData: [...new Set([
            ...params.synthesis.missingData,
            ...params.results.flatMap((result) => result.analysis?.missingData ?? []),
        ])],
    };
}

function fallback(results: AdvisorSpecialistReport[]): AdvisorReportSynthesis {
    const completed = results.filter((result) => result.analysis);
    return {
        introduction:
            completed.length > 0
                ? "นี่คือมุมมองจากผู้เชี่ยวชาญที่วิเคราะห์จากข้อมูลรถในระบบ เพื่อใช้ประกอบการตัดสินใจ"
                : "ขณะนี้ยังรวบรวมความเห็นจากผู้เชี่ยวชาญไม่ได้",
        sections: completed.map((result) => ({
            specialist: result.specialist,
            title: SPECIALIST_PERSONAS[result.specialist].name,
            summary: fallbackSummary(result),
            content: fallbackSectionContent(result),
        })),
        disagreements: [],
        missingData: [
            ...new Set(
                results.flatMap((result) => result.analysis?.missingData ?? [])
            ),
        ],
        conclusion:
            completed.length > 0
                ? "ข้อมูลเหล่านี้เป็นข้อมูลช่วยพิจารณา ควรตรวจสภาพ เอกสาร และข้อมูลที่ยังขาดก่อนตัดสินใจ"
                : "สามารถลองขอคำแนะนำเฉพาะด้านที่ยังไม่สำเร็จอีกครั้งได้",
        usedFallback: true,
    };
}

export async function synthesizeAdvisorReport(params: {
    candidates: CandidateFactSnapshot[];
    results: AdvisorSpecialistReport[];
    question: string | null;
    createModel?: () => SynthesisModel;
}): Promise<AdvisorReportSynthesis> {
    const successful = params.results.filter((result) => result.analysis);
    if (successful.length === 0) return fallback(params.results);

    try {
        const model =
            params.createModel?.() ??
            createRecommendationChatModel("advisor", {
                temperature: 0.2,
                maxTokens: 2800,
            });
        const response = await model.invoke([
            new SystemMessage(ADVISOR_SYNTHESIS_PROMPT),
            new HumanMessage(
                JSON.stringify({
                    question: params.question,
                    candidates: params.candidates,
                    specialistResults: successful,
                })
            ),
        ]);
        const parsed = synthesisSchema.safeParse(extractJson(response.content));
        if (!parsed.success) return fallback(params.results);

        const required = new Set<AdvisorSpecialist>(
            successful.map((result) => result.specialist)
        );
        const rendered = parsed.data.sections.map(
            (section) => section.specialist
        );
        const renderedSet = new Set(rendered);
        const allSuccessfulSectionsPresent =
            rendered.length === renderedSet.size &&
            renderedSet.size === required.size &&
            [...required].every((specialist) =>
                renderedSet.has(specialist)
            );
        const allText = [
            parsed.data.introduction,
            ...parsed.data.sections.flatMap((section) => [
                section.title,
                section.content,
            ]),
            ...parsed.data.disagreements,
            parsed.data.conclusion,
        ].join("\n");
        const fabricatedSingleSpecialistDisagreement =
            successful.length < 2 &&
            parsed.data.disagreements.length > 0;
        if (
            !allSuccessfulSectionsPresent ||
            containsForcedDecision(allText) ||
            fabricatedSingleSpecialistDisagreement
        ) {
            return fallback(params.results);
        }
        return { ...parsed.data, usedFallback: false };
    } catch (error) {
        console.error("advisor synthesis failed:", error);
        return fallback(params.results);
    }
}
