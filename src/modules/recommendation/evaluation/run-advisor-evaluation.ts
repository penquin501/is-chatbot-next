import { searchCars } from "@/modules/recommendation/car-search";
import { isRelevant, toLabels } from "@/modules/recommendation/evaluation/relevance";
import { computeMetrics } from "@/modules/recommendation/evaluation/metrics";
import { ADVISOR_TEST_CASES } from "@/modules/recommendation/evaluation/advisor-test-profiles";
import {
    rankBySingleAgent,
    rankByMultiAgent,
} from "@/modules/recommendation/evaluation/advisor-ranking";

const KS = [3, 5, 10];
const CANDIDATE_LIMIT = 15; // จำนวนรถดิบต่อ case ที่ให้ agent จัดอันดับ

type MetricSet = Record<string, { precision: number; recall: number; ndcg: number }>;
type Method = "baseline" | "single" | "multi";

type CaseResult = {
    name: string;
    candidateCount: number;
    totalRelevant: number;
    baseline: MetricSet;
    single: MetricSet;
    multi: MetricSet;
};

function averageMetrics(cases: CaseResult[], pick: Method): MetricSet {
    const out: MetricSet = {};
    for (const k of KS) {
        const key = `@${k}`;
        let p = 0, r = 0, n = 0;
        for (const c of cases) {
            p += c[pick][key].precision;
            r += c[pick][key].recall;
            n += c[pick][key].ndcg;
        }
        const len = cases.length || 1;
        out[key] = {
            precision: +(p / len).toFixed(4),
            recall: +(r / len).toFixed(4),
            ndcg: +(n / len).toFixed(4),
        };
    }
    return out;
}

/**
 * Phase 9.1 — Advisor Evaluation
 * เทียบ ranking 3 แบบบน candidate ชุดเดียวกัน (รถดิบจาก Car API ที่ยังมีคันไม่ตรงเงื่อนไขปน):
 *   - baseline : ลำดับดิบจาก Car API (ไม่ re-rank)
 *   - single   : LLM ตัวเดียวจัดอันดับ (ระบบเดิม)
 *   - multi    : ผู้เชี่ยวชาญ 4 คน debate → moderator จัดอันดับ (Phase 7)
 * ground truth = กฎ relevance (synthetic) — วัดว่าวิธีไหนดันรถ "ตรงเงื่อนไข" ขึ้นมาอันดับต้นได้ดีกว่า
 *
 * @param limitCases จำกัดจำนวน test case (ประหยัดเวลา/ค่า LLM); ไม่ระบุ = ครบทุก case
 */
export async function runAdvisorEvaluation(limitCases?: number) {
    const cases =
        typeof limitCases === "number" && limitCases > 0
            ? ADVISOR_TEST_CASES.slice(0, limitCases)
            : ADVISOR_TEST_CASES;

    const perCase: CaseResult[] = [];

    for (const tc of cases) {
        // รถดิบ (ไม่กรอง client) — ให้มีคันไม่ตรงเงื่อนไขปน เพื่อให้ ranking มีความหมาย
        // searchCars คืนผลดิบสูงสุด ~50 → slice เองให้เหลือชุดที่ agent จัดอันดับไหว
        const { candidates: raw } = await searchCars({
            sessionId: "advisor-eval",
            profile: tc.profile,
            limit: CANDIDATE_LIMIT,
        });
        const candidates = raw.slice(0, CANDIDATE_LIMIT);

        if (candidates.length < 2) continue; // น้อยเกินไป จัดอันดับไม่มีความหมาย

        const totalRelevant = candidates.filter((c) => isRelevant(c, tc.profile)).length;

        // ทั้งสอง agent จัดอันดับ candidate ชุดเดียวกัน (parallel ประหยัดเวลา)
        const [singleOrder, multiOrder] = await Promise.all([
            rankBySingleAgent(tc.profile, candidates),
            rankByMultiAgent(tc.profile, candidates),
        ]);

        perCase.push({
            name: tc.name,
            candidateCount: candidates.length,
            totalRelevant,
            baseline: computeMetrics(toLabels(candidates, tc.profile), totalRelevant, KS),
            single: computeMetrics(toLabels(singleOrder, tc.profile), totalRelevant, KS),
            multi: computeMetrics(toLabels(multiOrder, tc.profile), totalRelevant, KS),
        });
    }

    if (perCase.length === 0) {
        return {
            ok: false,
            error: "ไม่มี case ที่ประเมินได้ — Car API ว่างหรือไม่ตอบ",
        };
    }

    // เฉลี่ยเฉพาะ case ที่มี ground truth (relevant > 0) — case ที่ relevant = 0 หรือ = ทุกคัน ranking ไม่มีผล
    const valid = perCase.filter(
        (c) => c.totalRelevant > 0 && c.totalRelevant < c.candidateCount
    );

    return {
        ok: true,
        ks: KS,
        candidateLimit: CANDIDATE_LIMIT,
        evaluatedCases: valid.length,
        totalCases: perCase.length,
        average: {
            baseline: averageMetrics(valid, "baseline"),
            single: averageMetrics(valid, "single"),
            multi: averageMetrics(valid, "multi"),
        },
        perCase,
    };
}
