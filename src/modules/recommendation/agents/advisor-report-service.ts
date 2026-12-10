import type { Pool } from "pg";

import type {
    AdvisorMode,
    AdvisorReport,
    AdvisorSpecialist,
    AdvisorSpecialistReport,
    CompleteRecommendationProfile,
} from "../../../schema/recommendation-profile.schema.ts";
import { ADVISOR_CANDIDATE_LIMIT } from "../../../lib/recommendation/advisor-limits.ts";
import { buildProfileSummary } from "../profile-summary.ts";
import { buildRecommendationPresentation } from "../recommendation-presentation.ts";
import { findAdvisorSearchSnapshot } from "./advisor-snapshot.ts";
import { executeSpecialists } from "./specialist-executor.ts";
import { saveAdvisorReport } from "./advisor-report-store.ts";
import {
    generateAdvisorOverview,
    mergeSpecialistSynthesis,
} from "./advisor-report-synthesizer.ts";

export { ADVISOR_CANDIDATE_LIMIT };

/**
 * เลือกรถอันดับต้นให้ผู้เชี่ยวชาญ — **เฉพาะคันที่ผ่านการให้คะแนนและจัดอันดับครบแล้ว**
 *
 * สองข้อที่ต้องเป็นจริง
 * 1. เรียงตามอันดับที่ระบบจัดไว้จริง ไม่ใช่ลำดับที่ Car API ส่งกลับมา
 * 2. คันที่จัดอันดับไม่ได้ (`rank` เป็น null เพราะข้อมูลไม่พอให้คะแนน) ต้องไม่ถูกส่งไป
 *    แม้รถที่จัดอันดับได้จะมีไม่ถึงเพดาน — ผู้เชี่ยวชาญต้องวิเคราะห์จากผลที่วัดแล้วเท่านั้น
 *
 * เดิมส่งรถทั้งกอง (~50 คัน) ผู้เชี่ยวชาญจึงเลี่ยงไปสรุปภาพรวมของกองข้อมูล
 * แทนการวิเคราะห์รถเป็นคันๆ ตามหน้าที่ของตัวเอง
 */
export function selectAdvisorCandidates<
    T extends { rank: number | null },
>(items: T[], limit: number = ADVISOR_CANDIDATE_LIMIT): T[] {
    return items
        .filter((item) => item.rank !== null)
        .sort((left, right) => (left.rank ?? 0) - (right.rank ?? 0))
        .slice(0, limit);
}

export function addAdvisorVehicleLabels(
    results: AdvisorSpecialistReport[],
    candidates: Array<{
        carId: string;
        title?: string | null;
        brand?: string | null;
        model?: string | null;
        advisorRank?: number | null;
    }>
): AdvisorSpecialistReport[] {
    const byId = new Map(candidates.map((candidate) => [candidate.carId, candidate]));
    return results.map((result) => ({
        ...result,
        analysis: result.analysis
            ? {
                  ...result.analysis,
                  vehicleFindings: result.analysis.vehicleFindings.map((finding) => {
                      const candidate = byId.get(finding.vehicleId);
                      const vehicleLabel = candidate
                          ? candidate.title ||
                            [candidate.brand, candidate.model].filter(Boolean).join(" ") ||
                            finding.vehicleId
                          : finding.vehicleId;
                      return {
                          ...finding,
                          vehicleLabel,
                          advisorRank: candidate?.advisorRank ?? null,
                      };
                  }),
              }
            : null,
    }));
}

export async function analyzeAdvisorSearch(params: {
    pool: Pool;
    sessionId: string;
    userId: string;
    profile: CompleteRecommendationProfile;
    searchId: string;
    mode: AdvisorMode;
    specialists: AdvisorSpecialist[];
    question: string | null;
    operation?: "analyze" | "retry" | "add_specialist";
    reportId?: string | null;
}): Promise<AdvisorReport> {
    const operation = params.operation ?? "analyze";
    const snapshot = findAdvisorSearchSnapshot({
        profile: params.profile,
        searchId: params.searchId,
    });
    if (!snapshot) throw new Error("advisor search context not found");

    const candidates = selectAdvisorCandidates(
        buildRecommendationPresentation(snapshot).items
    ).map((item) => ({
        ...item.facts,
        advisorRank: item.rank,
        rankingReason: item.customerReason,
        rankingStrengths: item.strengths,
        rankingTradeoffs: item.tradeoffs,
        verificationItems: item.verificationItems,
    }));
    if (candidates.length === 0) throw new Error("no displayed cars to analyze");

    const existingReport = params.reportId
        ? params.profile.advisorReports.find(
              (report) => report.reportId === params.reportId
          ) ?? null
        : null;
    if (operation !== "analyze" && !existingReport) {
        throw new Error("advisor report not found");
    }

    const startedAt = Date.now();
    const profileSummary = buildProfileSummary(params.profile) ||
        "ยังไม่มีข้อมูลความต้องการที่ยืนยัน";
    const overviewOnly = operation === "analyze" && params.specialists.length > 1;
    const results = overviewOnly ? [] : await executeSpecialists({
        specialists: params.specialists.slice(0, 1),
        context: {
            searchId: snapshot.searchId,
            cycleId: snapshot.cycleId,
            profileSummary,
            candidates,
        },
        question: params.question,
    });
    const completedAt = new Date().toISOString();
    const persistedResults = addAdvisorVehicleLabels(
        results.map((result) => ({ ...result, completedAt })),
        candidates
    );
    const mergedResults = addAdvisorVehicleLabels(
        existingReport && operation !== "analyze"
            ? [
                  ...existingReport.results.filter(
                      (existing) =>
                          !params.specialists.includes(existing.specialist)
                  ),
                  ...persistedResults,
              ]
            : persistedResults,
        candidates
    );
    const baseSynthesis = overviewOnly
        ? await generateAdvisorOverview({
              candidates,
              profileSummary,
              question: params.question,
          })
        : existingReport?.synthesis ?? {
              introduction:
                  "วิเคราะห์รถอันดับต้นจากเงื่อนไขที่ยืนยันไว้แล้ว สามารถเปิดดูคำแนะนำเฉพาะด้านที่ต้องการได้",
              sections: [],
              disagreements: [],
              missingData: [],
              conclusion:
                  "ข้อมูลจากผู้เชี่ยวชาญเป็นข้อมูลประกอบการพิจารณา ผู้ใช้ยังเป็นผู้ตัดสินใจขั้นสุดท้าย",
              usedFallback: true,
          };
    const synthesis = mergeSpecialistSynthesis({
        synthesis: baseSynthesis,
        results: mergedResults,
    });
    const completed = mergedResults.filter(
        (result) => result.status === "completed"
    ).length;
    const insufficientData = mergedResults.filter(
        (result) => result.status === "insufficient_data"
    ).length;
    const failed = mergedResults.filter(
        (result) => result.status === "failed"
    ).length;
    const now = new Date().toISOString();
    const report: AdvisorReport = {
        reportId: existingReport?.reportId ?? crypto.randomUUID(),
        searchId: snapshot.searchId,
        cycleId: snapshot.cycleId,
        mode: params.mode,
        question: params.question,
        candidateVehicleIds: candidates.map((candidate) => candidate.carId),
        results: mergedResults,
        synthesis,
        overviewGenerated: existingReport?.overviewGenerated || overviewOnly,
        metrics: {
            modelCalls:
                (existingReport?.metrics.modelCalls ?? 0) +
                (overviewOnly ? 1 : results.length),
            specialistCalls:
                (existingReport?.metrics.specialistCalls ?? 0) + results.length,
            totalLatencyMs: Math.max(0, Date.now() - startedAt),
            completed,
            insufficientData,
            failed,
        },
        status:
            overviewOnly
                ? "completed"
                : completed === 0
                ? "failed"
                : failed > 0 || insufficientData > 0
                  ? "partial"
                  : "completed",
        createdAt: existingReport?.createdAt ?? now,
        updatedAt: now,
    };
    return saveAdvisorReport({
        pool: params.pool,
        sessionId: params.sessionId,
        userId: params.userId,
        report,
        operation,
    });
}
