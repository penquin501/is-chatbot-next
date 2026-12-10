import { INITIAL_RECOMMENDATION_PROFILE } from "@/modules/recommendation/profile-state";
import type { RecommendationProfile } from "@/modules/recommendation/profile-types";
import type { TestCase } from "@/modules/recommendation/evaluation/test-profiles";

function p(partial: Partial<RecommendationProfile>): RecommendationProfile {
    return { ...INITIAL_RECOMMENDATION_PROFILE, ...partial };
}

/**
 * Phase 9.1 — ชุดทดสอบเฉพาะ Advisor Evaluation
 *
 * ต่างจาก Phase 6 (test-profiles.ts) ตรงที่ทุก case เน้นเงื่อนไขที่ Car API "ไม่กรองให้"
 * (เกียร์ / ปี / ระยะทาง) — ทำให้รถดิบที่ API คืนมามีทั้งคันตรงและไม่ตรงเงื่อนไขปนกัน
 * จึงมี "ranking quality" ให้วัดจริง (ไม่ใช่ relevant ทุกคันเหมือน budget+bodyType อย่างเดียว)
 */
export const ADVISOR_TEST_CASES: TestCase[] = [
    {
        name: "เก๋ง ออโต้ ไมล์ต่ำ",
        profile: p({
            preferredBodyTypes: ["sedan"],
            transmission: "auto",
            maxMileage: 60000,
        }),
    },
    {
        name: "เก๋ง เกียร์ธรรมดา",
        profile: p({
            preferredBodyTypes: ["sedan"],
            transmission: "manual",
        }),
    },
    {
        name: "กระบะ ปีใหม่ ไมล์น้อย",
        profile: p({
            preferredBodyTypes: ["pickup-truck"],
            yearMin: 2019,
            maxMileage: 80000,
        }),
    },
    {
        name: "SUV ปีใหม่",
        profile: p({
            preferredBodyTypes: ["mpv-suv"],
            yearMin: 2018,
        }),
    },
    {
        name: "เก๋ง งบ+ออโต้+ปี",
        profile: p({
            budgetMax: 600000,
            preferredBodyTypes: ["sedan"],
            transmission: "auto",
            yearMin: 2016,
        }),
    },
];
