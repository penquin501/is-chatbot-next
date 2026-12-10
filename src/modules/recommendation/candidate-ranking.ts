import {
    adaptRecommendationProfile,
    type CandidateFactorScore,
    type CandidateFilterResult,
    type CandidateRankingResult,
    type CarSearchSnapshot,
    type CompleteRecommendationProfile,
    type RankingSnapshot,
    type RankingWeightSnapshot,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import { buildWeightSnapshotFromProfile } from "./weight-inference.ts";

export const SCORING_RULE_VERSION = "wp1a-ranking-3";

type ScoreContext = {
    profile: CompleteRecommendationProfile;
    candidates: CandidateFilterResult[];
};

function finite(values: Array<number | null>): number[] {
    return values.filter(
        (value): value is number => typeof value === "number" && Number.isFinite(value)
    );
}

function rangeScore(
    value: number | null,
    values: number[],
    direction: "higher" | "lower"
): number | null {
    if (value === null) return null;
    const minimum = Math.min(...values);
    const maximum = Math.max(...values);
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) return null;
    if (minimum === maximum) return 1;
    const normalized = (value - minimum) / (maximum - minimum);
    return direction === "higher" ? normalized : 1 - normalized;
}

function priceTarget(profile: CompleteRecommendationProfile): number | null {
    const budget = profile.activeCycle.budget;
    return (
        budget.target ??
        (profile.budgetMin !== null && profile.budgetMax !== null
            ? (profile.budgetMin + profile.budgetMax) / 2
            : null)
    );
}

function priceScore(
    price: number | null,
    context: ScoreContext
): { score: number | null; reason: string } {
    if (price === null || price <= 0) {
        return {
            score: null,
            reason: "ข้อมูลราคาไม่เพียงพอ",
        };
    }

    const target = priceTarget(context.profile);
    if (target !== null && target > 0) {
        return {
            score: Math.max(0, 1 - Math.abs(price - target) / target),
            reason: "วัดความใกล้เคียงกับราคาเป้าหมาย",
        };
    }

    const maximum =
        context.profile.activeCycle.budget.maximum ??
        context.profile.budgetMax;
    if (maximum !== null && maximum > 0) {
        return {
            score: rangeScore(
                price,
                finite(context.candidates.map((item) => item.facts.price)),
                "lower"
            ),
            reason: "เปรียบเทียบราคาที่ต่ำกว่าภายในเพดานงบ",
        };
    }

    return {
        score: null,
        reason: "ยังไม่มีราคาเป้าหมายหรือเพดานงบสำหรับเปรียบเทียบ",
    };
}

function normalizedText(value: string | null): string {
    return (value ?? "").trim().toLocaleLowerCase("th-TH");
}

function categoricalScore(
    actual: string | null,
    expected: string[]
): number | null {
    if (!actual || expected.length === 0) return null;
    const normalized = normalizedText(actual);
    return expected.some((item) => normalized.includes(normalizedText(item))) ? 1 : 0;
}

function factorScore(
    factor: string,
    candidate: CandidateFilterResult,
    context: ScoreContext
): Omit<CandidateFactorScore, "appliedWeight"> {
    const facts = candidate.facts;
    let actualValue: unknown = null;
    let normalizedScore: number | null = null;
    let reason = "";

    if (factor === "price") {
        actualValue = facts.price;
        const result = priceScore(facts.price, context);
        normalizedScore = result.score;
        reason = result.reason;
    } else if (factor === "year") {
        actualValue = facts.year;
        normalizedScore = rangeScore(
            facts.year,
            finite(context.candidates.map((item) => item.facts.year)),
            "higher"
        );
        reason = "เปรียบเทียบปีรถภายใน candidate set เดียวกัน";
    } else if (factor === "mileage") {
        actualValue = facts.mileageKm;
        normalizedScore = rangeScore(
            facts.mileageKm,
            finite(context.candidates.map((item) => item.facts.mileageKm)),
            "lower"
        );
        reason = "เปรียบเทียบเลขไมล์ภายใน candidate set เดียวกัน";
    } else if (factor === "brand") {
        actualValue = facts.brand;
        normalizedScore = categoricalScore(
            facts.brand,
            context.profile.preferredBrands
        );
        reason = "เทียบกับยี่ห้อที่ผู้ใช้ระบุว่าชอบ";
    } else if (factor === "bodyType") {
        actualValue = facts.bodyType;
        normalizedScore = categoricalScore(
            facts.bodyType,
            context.profile.preferredBodyTypes
        );
        reason = "เทียบกับประเภทรถที่ผู้ใช้ระบุ";
    } else if (factor === "transmission") {
        actualValue = facts.transmission;
        const expected = context.profile.transmission;
        normalizedScore = expected
            ? normalizedText(facts.transmission).startsWith(
                  expected === "auto" ? "auto" : "manual"
              )
                ? 1
                : 0
            : null;
        reason = "เทียบกับประเภทเกียร์ที่ผู้ใช้ระบุ";
    } else {
        return {
            factor,
            status: "unsupported",
            actualValue: null,
            normalizedScore: null,
            reason: "ระบบยังไม่มีข้อมูลที่เชื่อถือได้สำหรับให้คะแนนปัจจัยนี้",
        };
    }

    return {
        factor,
        status: normalizedScore === null ? "missing" : "scored",
        actualValue,
        normalizedScore,
        reason:
            normalizedScore === null
                ? `${reason}; ข้อมูลไม่เพียงพอ`
                : reason,
    };
}

export function availableRankingFactors(
    profileInput: RecommendationProfile,
    candidates: CandidateFilterResult[]
): string[] {
    const profile = adaptRecommendationProfile(profileInput);
    const factors: string[] = [];
    if (
        (profile.activeCycle.budget.target ??
            profile.activeCycle.budget.maximum ??
            profile.budgetMax) !== null &&
        candidates.some((item) => item.facts.price !== null && item.facts.price > 0)
    ) factors.push("price");
    if (candidates.some((item) => item.facts.year !== null)) factors.push("year");
    if (candidates.some((item) => item.facts.mileageKm !== null))
        factors.push("mileage");
    if (
        profile.preferredBrands.length > 0 &&
        candidates.some((item) => item.facts.brand !== null)
    ) factors.push("brand");
    if (
        profile.preferredBodyTypes.length > 0 &&
        candidates.some((item) => item.facts.bodyType !== null)
    ) factors.push("bodyType");
    if (
        profile.transmission !== null &&
        candidates.some((item) => item.facts.transmission !== null)
    ) factors.push("transmission");
    return factors;
}

function round(value: number): number {
    return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * แต้มพิเศษ "ความพร้อมขาย" — รถที่ข้อมูลครบทุกช่องที่ใช้ตัดสินใจ ได้คะแนนเพิ่ม
 *
 * เหตุผล (PO, 7 ส.ค. 2569): รถที่ร้านกรอกข้อมูลครบมีความพร้อมสำหรับขายมากกว่า
 *
 * ขนาด 0.1 มาจากการวัดกับข้อมูลจริง: คะแนนรวมของระบบวิ่งอยู่ในช่วงประมาณ
 * 0.075–0.662 (สเกล 0–1) แต้ม 0.1 จึงพลิกอันดับได้เมื่อคะแนนสูสี แต่ไม่กลบ
 * เงื่อนไขที่ลูกค้าบอกเอง — ถ้าใช้ 1.0 ตามที่คุยกันตอนแรก รถข้อมูลครบจะยึด
 * ทุกอันดับต้นทันที (วัดแล้ว 5/5) แม้จะแพงกว่าคันอื่นสองแสนบาท
 *
 * ไม่นับ features/highlights เพราะข้อมูลจริงว่างทุกคัน นับไปก็ไม่แยกอะไร
 */
export const SALES_READINESS_BONUS = 0.1;

const SALES_READINESS_FIELDS = [
    "price",
    "year",
    "mileageKm",
    "bodyType",
    "brand",
    "model",
    "fuel",
    "transmission",
] as const;

export function isSalesReady(facts: CandidateFilterResult["facts"]): boolean {
    return SALES_READINESS_FIELDS.every((field) => {
        const value = facts[field];
        return value !== null && value !== undefined && value !== "";
    });
}

function scoreCandidate(
    candidate: CandidateFilterResult,
    weightSnapshot: RankingWeightSnapshot,
    context: ScoreContext,
    previousRanks: Map<string, number>
): CandidateRankingResult {
    if (candidate.status === "excluded") {
        return {
            vehicleId: candidate.vehicleId,
            rank: null,
            previousRank: previousRanks.get(candidate.vehicleId) ?? null,
            totalScore: null,
            rankingStatus: "needs_verification",
            factorScores: [],
            missingFactors: [],
        };
    }

    const rawScores = weightSnapshot.weights.map((weight) => ({
        weight,
        score: factorScore(weight.factor, candidate, context),
    }));
    const scoredWeight = rawScores.reduce(
        (sum, item) =>
            item.score.status === "scored" ? sum + item.weight.weight : sum,
        0
    );
    const factorScores: CandidateFactorScore[] = rawScores.map(({ weight, score }) => ({
        ...score,
        appliedWeight:
            score.status === "scored" && scoredWeight > 0
                ? round(weight.weight / scoredWeight)
                : null,
    }));
    const weightedScore =
        scoredWeight > 0
            ? factorScores.reduce(
                  (sum, score) =>
                      sum +
                      (score.normalizedScore ?? 0) *
                          (score.appliedWeight ?? 0),
                  0
              )
            : null;
    // กันแต้มพิเศษไว้ 10% ของสเกล แล้วให้ปัจจัยที่ลูกค้าสนใจใช้ 90% ที่เหลือ
    // (ไม่บวกทับตรงๆ เพื่อให้คะแนนรวมยังอยู่ในช่วง 0–1 ตามที่ส่วนอื่นของระบบถือว่าเป็นจริง)
    const totalScore =
        weightedScore === null
            ? null
            : round(
                  weightedScore * (1 - SALES_READINESS_BONUS) +
                      (isSalesReady(candidate.facts)
                          ? SALES_READINESS_BONUS
                          : 0)
              );
    const missingFactors = factorScores
        .filter((score) => score.status !== "scored")
        .map((score) => score.factor);
    const rankingStatus =
        candidate.status === "needs_verification" ||
        totalScore === null ||
        scoredWeight < 0.5
            ? "needs_verification"
            : "ranked";

    return {
        vehicleId: candidate.vehicleId,
        rank: null,
        previousRank: previousRanks.get(candidate.vehicleId) ?? null,
        totalScore,
        rankingStatus,
        factorScores,
        missingFactors,
    };
}

function tieBreak(
    left: CandidateRankingResult,
    right: CandidateRankingResult,
    candidates: Map<string, CandidateFilterResult>,
    profile: CompleteRecommendationProfile
): number {
    if (left.rankingStatus !== right.rankingStatus)
        return left.rankingStatus === "ranked" ? -1 : 1;
    const leftSoftMatches = softPreferenceMatchCount(
        candidates.get(left.vehicleId),
        profile
    );
    const rightSoftMatches = softPreferenceMatchCount(
        candidates.get(right.vehicleId),
        profile
    );
    if (leftSoftMatches !== rightSoftMatches)
        return rightSoftMatches - leftSoftMatches;
    if ((left.totalScore ?? -1) !== (right.totalScore ?? -1))
        return (right.totalScore ?? -1) - (left.totalScore ?? -1);
    if (left.missingFactors.length !== right.missingFactors.length)
        return left.missingFactors.length - right.missingFactors.length;

    const leftFacts = candidates.get(left.vehicleId)?.facts;
    const rightFacts = candidates.get(right.vehicleId)?.facts;
    const target = priceTarget(profile);
    if (target !== null) {
        const leftDistance =
            leftFacts?.price === null || leftFacts?.price === undefined
                ? Number.POSITIVE_INFINITY
                : Math.abs(leftFacts.price - target);
        const rightDistance =
            rightFacts?.price === null || rightFacts?.price === undefined
                ? Number.POSITIVE_INFINITY
                : Math.abs(rightFacts.price - target);
        if (leftDistance !== rightDistance) return leftDistance - rightDistance;
    } else if (
        (profile.activeCycle.budget.maximum ?? profile.budgetMax) !== null
    ) {
        const leftPrice = leftFacts?.price ?? Number.POSITIVE_INFINITY;
        const rightPrice = rightFacts?.price ?? Number.POSITIVE_INFINITY;
        if (leftPrice !== rightPrice) return leftPrice - rightPrice;
    }
    if ((leftFacts?.mileageKm ?? Infinity) !== (rightFacts?.mileageKm ?? Infinity))
        return (leftFacts?.mileageKm ?? Infinity) -
            (rightFacts?.mileageKm ?? Infinity);
    if ((leftFacts?.year ?? -Infinity) !== (rightFacts?.year ?? -Infinity))
        return (rightFacts?.year ?? -Infinity) - (leftFacts?.year ?? -Infinity);
    return left.vehicleId.localeCompare(right.vehicleId);
}

function softPreferenceMatchCount(
    candidate: CandidateFilterResult | undefined,
    profile: CompleteRecommendationProfile
): number {
    if (!candidate) return 0;
    const softFields = new Set(
        profile.activeCycle.wishlistSoftPreferenceFields
    );
    const facts = candidate.facts;
    let matches = 0;

    if (
        softFields.has("preferredBrands") &&
        categoricalScore(facts.brand, profile.preferredBrands) === 1
    ) matches += 1;
    if (
        softFields.has("preferredBodyTypes") &&
        categoricalScore(facts.bodyType, profile.preferredBodyTypes) === 1
    ) matches += 1;
    if (
        softFields.has("transmission") &&
        profile.transmission &&
        normalizedText(facts.transmission).startsWith(
            profile.transmission === "auto" ? "auto" : "manual"
        )
    ) matches += 1;
    if (
        (softFields.has("yearMin") || softFields.has("yearMax")) &&
        facts.year !== null &&
        (profile.yearMin === null || facts.year >= profile.yearMin) &&
        (profile.yearMax === null || facts.year <= profile.yearMax)
    ) matches += 1;
    if (
        softFields.has("maxMileage") &&
        facts.mileageKm !== null &&
        profile.maxMileage !== null &&
        facts.mileageKm <= profile.maxMileage
    ) matches += 1;

    return matches;
}

export function rankSearchSnapshot(params: {
    profile: RecommendationProfile;
    searchSnapshot: CarSearchSnapshot;
    weightSnapshot?: RankingWeightSnapshot;
    rankedAt: string;
}): { searchSnapshot: CarSearchSnapshot; ranking: RankingSnapshot } {
    const profile = adaptRecommendationProfile(params.profile);
    const candidates = params.searchSnapshot.candidates;
    const availableFactors = availableRankingFactors(profile, candidates);
    const weightSnapshot =
        params.weightSnapshot ??
        buildWeightSnapshotFromProfile({
            profile,
            availableFactors,
        });
    const previous =
        params.searchSnapshot.rankings[
            params.searchSnapshot.rankings.length - 1
        ];
    const previousRanks = new Map(
        (previous?.candidateScores ?? [])
            .filter((item) => item.rank !== null)
            .map((item) => [item.vehicleId, item.rank as number])
    );
    const context = { profile, candidates };
    const candidateMap = new Map(
        candidates.map((candidate) => [candidate.vehicleId, candidate])
    );
    const scored = candidates
        .map((candidate) =>
            scoreCandidate(candidate, weightSnapshot, context, previousRanks)
        )
        .sort((left, right) =>
            tieBreak(left, right, candidateMap, profile)
        );
    let rank = 0;
    const candidateScores = scored.map((candidate) => {
        if (candidate.totalScore === null) return candidate;
        rank += 1;
        return { ...candidate, rank };
    });
    const ranking: RankingSnapshot = {
        rankingRevision: params.searchSnapshot.rankings.length + 1,
        rankedAt: params.rankedAt,
        scoringRuleVersion: SCORING_RULE_VERSION,
        weightSnapshot,
        candidateScores,
    };
    return {
        ranking,
        searchSnapshot: {
            ...params.searchSnapshot,
            rankings: [...params.searchSnapshot.rankings, ranking],
        },
    };
}

export function rerankLatestSearchSnapshot(params: {
    profile: RecommendationProfile;
    rankedAt: string;
}): {
    profile: CompleteRecommendationProfile;
    ranking: RankingSnapshot | null;
} {
    const profile = adaptRecommendationProfile(params.profile);
    const index = profile.activeCycle.searchSnapshots.length - 1;
    if (index < 0) return { profile, ranking: null };
    const result = rankSearchSnapshot({
        profile,
        searchSnapshot: profile.activeCycle.searchSnapshots[index],
        rankedAt: params.rankedAt,
    });
    const snapshots = [...profile.activeCycle.searchSnapshots];
    snapshots[index] = result.searchSnapshot;
    return {
        ranking: result.ranking,
        profile: {
            ...profile,
            activeCycle: {
                ...profile.activeCycle,
                updatedAt: params.rankedAt,
                searchSnapshots: snapshots,
            },
        },
    };
}
