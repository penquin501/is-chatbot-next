import { searchCars } from "@/modules/recommendation/car-search";
import { filterCarsByProfile } from "@/lib/recommendation/car-filter";
import { isRelevant, toLabels } from "@/modules/recommendation/evaluation/relevance";
import { computeMetrics } from "@/modules/recommendation/evaluation/metrics";
import { TEST_CASES } from "@/modules/recommendation/evaluation/test-profiles";
import { INITIAL_RECOMMENDATION_PROFILE } from "@/modules/recommendation/profile-state";

const KS = [3, 5, 10];

type MetricSet = Record<string, { precision: number; recall: number; ndcg: number }>;

type CaseResult = {
    name: string;
    totalRelevant: number;
    systemReturned: number;
    system: MetricSet;
    baseline: MetricSet;
};

// เฉลี่ย metric ของหลาย case (เฉพาะ case ที่มี relevant > 0)
function averageMetrics(cases: CaseResult[], pick: "system" | "baseline"): MetricSet {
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
 * Phase 6 — รัน evaluation: เทียบ "ระบบ (profile + filter)" กับ "baseline (ไม่ใช้ profile)"
 * ground truth = กฎ relevance (synthetic) เทียบกับ inventory จริงจาก Car API
 *
 * หมายเหตุ: inventory pool = empty-profile fetch (limit 100) ใช้เป็นทั้ง baseline และฐานนับ relevant ทั้งหมด
 * (recall denominator เป็น approximation ของ "relevant ทั้ง inventory")
 */
export async function runEvaluation() {
    const { candidates: pool } = await searchCars({
        sessionId: "eval-pool",
        profile: INITIAL_RECOMMENDATION_PROFILE,
        limit: 100,
    });

    if (pool.length === 0) {
        return {
            ok: false,
            error: "inventory ว่าง — Car API ไม่ตอบ หรือไม่มีรถ",
        };
    }

    const perCase: CaseResult[] = [];

    for (const tc of TEST_CASES) {
        const totalRelevant = pool.filter((c) => isRelevant(c, tc.profile)).length;

        // system: ค้นด้วย profile + กรอง client (เหมือน production จริง)
        const { candidates } = await searchCars({
            sessionId: "eval-sys",
            profile: tc.profile,
            limit: 50,
        });
        const systemCars = filterCarsByProfile(candidates, tc.profile);
        const systemLabels = toLabels(systemCars, tc.profile);

        // baseline: ไม่ใช้ profile (pool ตามลำดับ default ของ API)
        const baselineLabels = toLabels(pool, tc.profile);

        perCase.push({
            name: tc.name,
            totalRelevant,
            systemReturned: systemCars.length,
            system: computeMetrics(systemLabels, totalRelevant, KS),
            baseline: computeMetrics(baselineLabels, totalRelevant, KS),
        });
    }

    // เฉลี่ยเฉพาะ case ที่มี ground truth (relevant > 0)
    const valid = perCase.filter((c) => c.totalRelevant > 0);

    return {
        ok: true,
        ks: KS,
        poolSize: pool.length,
        evaluatedCases: valid.length,
        totalCases: perCase.length,
        average: {
            system: averageMetrics(valid, "system"),
            baseline: averageMetrics(valid, "baseline"),
        },
        perCase,
    };
}
