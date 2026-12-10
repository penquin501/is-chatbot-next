import {
    adaptRecommendationProfile,
    type CarSearchSnapshot,
    type CompleteRecommendationProfile,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import {
    CANDIDATE_FILTERING_RULE_VERSION,
    filterCandidates,
} from "./candidate-filter.ts";
import { rankSearchSnapshot } from "./candidate-ranking.ts";
import type { CarCandidate, CarSearchResponse } from "../../types/car.ts";
import { normalizeCarApiUrl, resolveCarApiUrl } from "./car-api-config.ts";
import type { Pool } from "pg";
import {
    recordInventorySnapshot,
    recordRecommendationPresentedEvents,
} from "./business-dashboard-inventory.ts";

const SEARCH_PATH = "/api/public/cars/search";

// แปลง RecommendationProfile → request body ของ Car API
// ส่งเฉพาะ field ที่ API รองรับ (budget/bodyType/brands)
//
// ยี่ห้อที่ลูกค้าระบุเอง → `requiredBrands` (API คัดเฉพาะยี่ห้อนั้น มีผลทุกโหมดการเรียง)
// เพราะลูกค้าบอกยี่ห้อมาแล้วเห็นยี่ห้ออื่นจะอ่านว่าบอทไม่ฟัง
//
// ตอน Wishlist ลดยี่ห้อเป็นเงื่อนไขหยวน → **ไม่ส่งยี่ห้อไป API เลย**
// ห้ามเปลี่ยนไปส่ง `preferredBrands` แทน: วัดกับ API จริง 6 ส.ค. 2569 พบว่า
// `preferredBrands` ดึงรถยี่ห้อนั้นขึ้นมาก่อนทั้งหมด (ขอ 100 คัน ได้ TOYOTA 100/100
// ขณะที่ในกองเดียวกันมี TOYOTA จริงแค่ 16 คันใน 100 คันแรก) จึงกลายเป็นการกรองแข็ง
// โดยพฤตินัยเมื่อยี่ห้อนั้นมีของเยอะ → ไม่เกิดการเปิดกว้างตามเจตนาของฟีเจอร์
// ความชอบยี่ห้อไม่หายไปไหน เพราะตัวจัดอันดับฝั่งเราให้คะแนนยี่ห้อจาก
// `profile.preferredBrands` อยู่แล้ว (candidate-ranking.ts) → ได้ทั้งกองกว้างและยี่ห้อที่ชอบขึ้นก่อน
export function buildSearchProfile(
    profile: RecommendationProfile
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const adapted = adaptRecommendationProfile(profile);
    const softFields = new Set(
        adapted.activeCycle.wishlistSoftPreferenceFields
    );

    if (adapted.budgetMin !== null) out.budgetMin = adapted.budgetMin;
    if (adapted.budgetMax !== null) out.budgetMax = adapted.budgetMax;
    // ทรงรถมีช่องเดียวและ API กรองแข็งเสมอ → ถ้าถูกลดเป็นหยวนก็ไม่ส่ง (เหมือนเดิม)
    if (
        adapted.preferredBodyTypes.length > 0 &&
        !softFields.has("preferredBodyTypes")
    )
        out.preferredBodyTypes = adapted.preferredBodyTypes;
    if (
        adapted.preferredBrands.length > 0 &&
        !softFields.has("preferredBrands")
    )
        out.requiredBrands = adapted.preferredBrands;
    if (adapted.avoidBrands.length > 0)
        out.avoidBrands = adapted.avoidBrands;

    return out;
}

export type CarSearchResult = {
    candidates: CarCandidate[];
    requestBody: Record<string, unknown>;
};

export function shouldSearchCars(
    conversationAction: "provide_info" | "search_now" | "skip" | "no_change"
): boolean {
    return conversationAction === "search_now";
}

type SearchDependencies = {
    fetchImpl?: typeof fetch;
    baseUrl?: string;
    now?: () => number;
    dashboardDatabase?: Pick<Pool, "query">;
};

/**
 * ค้นหารถจาก Car API ตาม profile
 * คืน { candidates, requestBody } โดยยังไม่ตัด candidates ออก
 * searchCandidatesForCycle จะประเมิน must-have ที่ backend และเก็บ snapshot ต่อ
 * candidates อาจ [] ถ้าไม่พบ; โยน error เมื่อเรียก API ไม่สำเร็จ
 */
export async function searchCars(params: {
    sessionId: string;
    profile: RecommendationProfile;
    limit?: number;
    sortBy?: string;
}, dependencies: SearchDependencies = {}): Promise<CarSearchResult> {
    // ขอ pool ใหญ่จาก API เผื่อโดนกรองเงื่อนไขที่ API ไม่รองรับ (ปี/เกียร์/ระยะทาง) ออกไป
    const apiLimit = Math.max(params.limit ?? 12, 50);

    const now = dependencies.now ?? Date.now;
    const baseUrl = dependencies.baseUrl
        ? normalizeCarApiUrl(dependencies.baseUrl)
        : resolveCarApiUrl();
    const requestBody = {
        traceId: `rec-${params.sessionId}-${now()}`,
        sessionId: params.sessionId,
        profile: buildSearchProfile(params.profile),
        limit: apiLimit,
        sortBy: params.sortBy ?? "relevance",
    };

    const fetchImpl = dependencies.fetchImpl ?? fetch;
    const res = await fetchImpl(`${baseUrl}${SEARCH_PATH}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
        cache: "no-store",
    });

    if (!res.ok) {
        throw new Error(`car api responded ${res.status}`);
    }

    const data = (await res.json()) as CarSearchResponse;
    const candidates = Array.isArray(data.candidates) ? data.candidates : [];

    return { candidates, requestBody };
}

export type CandidateSearchResult = {
    profile: CompleteRecommendationProfile;
    snapshot: CarSearchSnapshot;
    groups: ReturnType<typeof filterCandidates>;
};

export async function searchCandidatesForCycle(
    params: {
        sessionId: string;
        profile: RecommendationProfile;
        limit?: number;
        sortBy?: string;
    },
    dependencies: SearchDependencies & {
        nowIso?: () => string;
        createSearchId?: () => string;
        ranker?: typeof rankSearchSnapshot;
    } = {}
): Promise<CandidateSearchResult> {
    const profile = adaptRecommendationProfile(params.profile);
    if (!profile.activeCycle.cycleId) {
        throw new Error("active recommendation cycle is required for car search");
    }

    const result = await searchCars({ ...params, profile }, dependencies);
    const groups = filterCandidates(result.candidates, profile);
    const searchedAt = (dependencies.nowIso ?? (() => new Date().toISOString()))();
    const unrankedSnapshot: CarSearchSnapshot = {
        searchId:
            dependencies.createSearchId?.() ??
            `search-${profile.activeCycle.cycleId}-${Date.now()}`,
        cycleId: profile.activeCycle.cycleId,
        scenarioId:
            profile.activeCycle.temporaryScenario?.scenarioId ?? null,
        searchedAt,
        filteringRuleVersion: CANDIDATE_FILTERING_RULE_VERSION,
        requestBody: result.requestBody,
        rawCandidateCount: result.candidates.length,
        candidates: groups.all,
        rankings: [],
    };
    let snapshot = unrankedSnapshot;
    try {
        snapshot = (dependencies.ranker ?? rankSearchSnapshot)({
            profile,
            searchSnapshot: unrankedSnapshot,
            rankedAt: searchedAt,
        }).searchSnapshot;
    } catch (rankingError) {
        console.error("candidate ranking fallback:", rankingError);
    }

    if (dependencies.dashboardDatabase) {
        try {
            await recordInventorySnapshot(dependencies.dashboardDatabase, snapshot);
            await recordRecommendationPresentedEvents(dependencies.dashboardDatabase, snapshot, params.sessionId);
        } catch (dashboardError) {
            console.error("business dashboard inventory snapshot error:", dashboardError);
        }
    }

    return {
        snapshot,
        groups,
        profile: {
            ...profile,
            activeCycle: {
                ...profile.activeCycle,
                updatedAt: searchedAt,
                searchSnapshots: [
                    ...profile.activeCycle.searchSnapshots,
                    snapshot,
                ],
            },
        },
    };
}
