import {
    INITIAL_RECOMMENDATION_PROFILE,
} from "@/modules/recommendation/profile-state";
import type { RecommendationProfile } from "@/modules/recommendation/profile-types";

export type TestCase = {
    name: string;
    profile: RecommendationProfile;
};

// helper: สร้าง profile จากค่าบางส่วน (ที่เหลือเป็น default/null)
function p(partial: Partial<RecommendationProfile>): RecommendationProfile {
    return { ...INITIAL_RECOMMENDATION_PROFILE, ...partial };
}

/**
 * ชุดทดสอบ Phase 6 — ครอบคลุมเงื่อนไขหลากหลาย
 * ground truth คำนวณ runtime จากกฎ relevance (synthetic) เทียบกับ inventory จริงจาก Car API
 */
export const TEST_CASES: TestCase[] = [
    {
        name: "งบกลาง + รถเก๋ง",
        profile: p({ budgetMax: 500000, preferredBodyTypes: ["sedan"] }),
    },
    {
        name: "SUV ครอบครัว งบสูง",
        profile: p({ budgetMin: 500000, budgetMax: 1500000, preferredBodyTypes: ["mpv-suv"] }),
    },
    {
        name: "รถเก๋ง ออโต้ ไมล์น้อย",
        profile: p({
            budgetMax: 400000,
            preferredBodyTypes: ["sedan"],
            transmission: "auto",
            maxMileage: 80000,
        }),
    },
    {
        name: "กระบะ ปีใหม่",
        profile: p({ preferredBodyTypes: ["pickup-truck"], yearMin: 2018 }),
    },
    {
        name: "งบน้อย ไม่เอา BMW",
        profile: p({ budgetMax: 300000, avoidBrands: ["bmw"] }),
    },
    {
        name: "เกียร์ธรรมดา งบประหยัด",
        profile: p({ budgetMax: 350000, transmission: "manual" }),
    },
];
