import type {
    CandidateFactorScore,
    CandidateFilterResult,
    CandidateRankingResult,
    CarSearchSnapshot,
} from "../../schema/recommendation-profile.schema.ts";
import type { RecommendationProfile } from "./profile-types.ts";

export const PRESENTATION_RULE_VERSION = "wp2-presentation-2";

export type RecommendationDataStatus =
    | "sufficient"
    | "partial"
    | "needs_verification";

export type PresentedCar = {
    vehicleId: string;
    facts: CandidateFilterResult["facts"];
    rank: number | null;
    previousRank: number | null;
    status: "ranked" | "needs_verification";
    dataStatus: RecommendationDataStatus;
    customerReason: string;
    reason: string;
    strengths: string[];
    tradeoffs: string[];
    verificationItems: string[];
    /** @deprecated Use verificationItems. */
    cautions: string[];
    comparison: string;
    image: {
        status: "unavailable";
        alt: string;
    };
};

export type RecommendationPresentation = {
    searchId: string;
    scenarioId: string | null;
    rankingRevision: number | null;
    ruleVersion: string;
    status: "ready" | "empty" | "ranking_fallback";
    items: PresentedCar[];
};

export function buildSearchAssistantMessage(
    presentation: RecommendationPresentation,
    profile?: RecommendationProfile
): string {
    if (presentation.items.length === 0) {
        if (
            profile &&
            (profile.yearMin !== null || profile.yearMax !== null)
        ) {
            return "ตอนนี้ยังไม่พบรถที่ตรงกับช่วงปีดังกล่าวครับ หากต้องการปรับการค้นหา คุณอยากได้รถช่วงปีไหนเป็นพิเศษครับ?";
        }
        return "ค้นหาตามเงื่อนไขให้แล้วครับ แต่รอบนี้ยังไม่พบรถที่แสดงได้ ลองปรับเงื่อนไขบางส่วนแล้วค้นหาอีกครั้งได้ครับ";
    }

    const shownCount = Math.min(3, presentation.items.length);
    return `ค้นหาและจัดอันดับรถตามเงื่อนไขให้แล้วครับ ผมแสดง ${shownCount} อันดับแรกไว้ด้านล่าง คุณสามารถดูเหตุผลเปรียบเทียบและเลือก “สนใจคันนี้” หรือ “ยังไม่ตรงใจ” ได้ครับ`;
}

export function buildRerankingAssistantMessage(
    presentation: RecommendationPresentation
): string {
    const first = presentation.items.find((item) => item.rank === 1);
    if (!first) {
        return "ปรับอันดับตามปัจจัยที่คุณให้ความสำคัญแล้วครับ แต่ข้อมูลรอบนี้ยังไม่เพียงพอสำหรับระบุรถอันดับ 1 อย่างมั่นใจ กรุณาดูข้อมูลที่ต้องตรวจสอบเพิ่มเติมบนการ์ดรถครับ";
    }

    const name =
        first.facts.title ??
        (`${first.facts.brand ?? ""} ${first.facts.model ?? ""}`.trim() ||
            "รถคันที่แสดง");
    const price =
        first.facts.price === null
            ? ""
            : ` ราคา ${formatNumber(first.facts.price)} บาท`;
    const mileage =
        first.facts.mileageKm === null
            ? ""
            : ` เลขไมล์ ${formatNumber(first.facts.mileageKm)} กม.`;
    const comparisonPoints = [...first.strengths, ...first.tradeoffs].slice(
        0,
        2
    );
    // ข้อความเปรียบเทียบระบุคันอ้างอิงมาในตัวแล้ว จึงไม่ต้องเติม "เมื่อเทียบกับอันดับ 2" ซ้ำ
    const comparison =
        comparisonPoints.length > 0
            ? ` คันนี้${comparisonPoints.join(" และ ")}`
            : "";

    return `ปรับอันดับตามปัจจัยที่คุณให้ความสำคัญแล้วครับ อันดับ 1 คือ ${name}${price}${mileage}${comparison} คุณสามารถดูรายละเอียดและเลือก “สนใจคันนี้” หรือ “ยังไม่ตรงใจ” บนการ์ดได้ครับ`;
}

const FACTOR_LABELS: Record<string, string> = {
    price: "ราคา",
    year: "ปีรถ",
    mileage: "เลขไมล์",
    brand: "ยี่ห้อ",
    bodyType: "ประเภทรถ",
    transmission: "เกียร์",
    fuel: "เชื้อเพลิง",
};

function label(factor: string): string {
    return FACTOR_LABELS[factor] ?? factor;
}

type ComparisonPoint = {
    text: string;
    favorable: boolean;
};

function formatNumber(value: number): string {
    return new Intl.NumberFormat("th-TH").format(value);
}

function numeric(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * ข้อความเปรียบเทียบต้องระบุ "เทียบกับคันไหน" ในตัวเอง เพราะถูกแสดงเดี่ยวๆ บนการ์ดรถ
 * และถูกส่งเข้า prompt ให้โมเดลอ่าน — ถ้าเขียนแค่ "ราคาต่ำกว่า 220,000 บาท"
 * จะอ่านได้ว่าเป็นราคาของรถคันนั้น ทั้งที่เป็นส่วนต่างจากคันอ้างอิง
 */
function referenceLabel(referenceRank: number | null): string {
    return referenceRank === null
        ? "คันที่นำมาเทียบ"
        : `อันดับ ${referenceRank}`;
}

function compareFactor(
    score: CandidateFactorScore,
    reference: CandidateFactorScore,
    referenceRank: number | null
): ComparisonPoint | null {
    if (
        score.status !== "scored" ||
        reference.status !== "scored" ||
        score.normalizedScore === null ||
        reference.normalizedScore === null ||
        score.normalizedScore === reference.normalizedScore
    ) return null;

    const favorable = score.normalizedScore > reference.normalizedScore;
    const actual = numeric(score.actualValue);
    const referenceActual = numeric(reference.actualValue);
    const versus = referenceLabel(referenceRank);

    if (score.factor === "price") {
        if (
            score.reason.includes("ราคาที่ต่ำกว่า") &&
            actual !== null &&
            referenceActual !== null
        ) {
            const difference = Math.abs(actual - referenceActual);
            return {
                text: `ราคา${actual < referenceActual ? "ต่ำกว่า" : "สูงกว่า"}${versus} อยู่ ${formatNumber(difference)} บาท`,
                favorable,
            };
        }
        return {
            text: `ราคา${favorable ? "ใกล้" : "ห่างจาก"}เป้าหมายมากกว่า${versus}`,
            favorable,
        };
    }

    if (
        score.factor === "mileage" &&
        actual !== null &&
        referenceActual !== null
    ) {
        const difference = Math.abs(actual - referenceActual);
        return {
            text: `เลขไมล์${actual < referenceActual ? "ต่ำกว่า" : "สูงกว่า"}${versus} อยู่ ${formatNumber(difference)} กม.`,
            favorable,
        };
    }

    if (
        score.factor === "year" &&
        actual !== null &&
        referenceActual !== null
    ) {
        const difference = Math.abs(actual - referenceActual);
        return {
            text: `ปีรถ${actual > referenceActual ? "ใหม่กว่า" : "เก่ากว่า"}${versus} อยู่ ${formatNumber(difference)} ปี`,
            favorable,
        };
    }

    if (["brand", "bodyType", "transmission"].includes(score.factor)) {
        return {
            text: favorable
                ? `${label(score.factor)}ตรงความต้องการมากกว่า${versus}`
                : `${label(score.factor)}ตรงความต้องการน้อยกว่า${versus}`,
            favorable,
        };
    }

    return null;
}

function missingFactors(
    candidate: CandidateFilterResult,
    ranking: CandidateRankingResult | null
): string[] {
    return [
        ...new Set([
            ...(ranking?.factorScores ?? [])
                .filter(
                    (score) =>
                        score.status === "missing" ||
                        score.status === "unsupported"
                )
                .map((score) => score.factor),
            ...candidate.decisions
                .filter((decision) => decision.status === "unknown")
                .map((decision) => decision.factor),
        ]),
    ];
}

function verificationText(factor: string): string {
    return `ยังไม่มีข้อมูล${label(factor)}ในระบบ`;
}

const BODY_TYPE_LABELS: Record<string, string> = {
    sedan: "รถเก๋ง",
    hatchback: "รถแฮตช์แบ็ก",
    "mpv-suv": "SUV/MPV",
    "pickup-truck": "รถกระบะ",
    van: "รถตู้",
};

function stringArray(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
}

function formatMatchedDecision(
    decision: CandidateFilterResult["decisions"][number]
): string | null {
    const factor = decision.factor.toLowerCase();
    if (["year", "ปี", "ปีรถ"].includes(factor)) {
        return typeof decision.actualValue === "number"
            ? `ปี ${decision.actualValue}`
            : null;
    }
    if (["mileage", "mileagekm", "เลขไมล์", "ระยะทาง"].includes(factor)) {
        return typeof decision.actualValue === "number"
            ? `เลขไมล์ ${formatNumber(decision.actualValue)} กม.`
            : null;
    }
    if (["transmission", "เกียร์"].includes(factor)) {
        const value = String(decision.actualValue ?? "").toLowerCase();
        if (["auto", "automatic"].includes(value)) return "เกียร์ออโต้";
        if (["manual"].includes(value)) return "เกียร์ธรรมดา";
    }
    return null;
}

function buildCustomerReason(params: {
    candidate: CandidateFilterResult;
    searchProfile: Record<string, unknown>;
    strengths: string[];
    tradeoffs: string[];
}): string {
    const { candidate, searchProfile, strengths, tradeoffs } = params;
    const matches: string[] = [];
    const requestedBodyTypes = stringArray(searchProfile.preferredBodyTypes);
    if (
        candidate.facts.bodyType &&
        requestedBodyTypes.includes(candidate.facts.bodyType)
    ) {
        matches.push(
            BODY_TYPE_LABELS[candidate.facts.bodyType] ??
                candidate.facts.bodyType
        );
    }
    candidate.decisions
        .filter((decision) => decision.status === "pass")
        .map(formatMatchedDecision)
        .filter((item): item is string => item !== null)
        .forEach((item) => {
            if (!matches.includes(item)) matches.push(item);
        });

    if (matches.length > 0) {
        return `ตรงกับสิ่งที่คุณมองหา: ${matches.slice(0, 3).join(" · ")}`;
    }
    if (strengths.length > 0) {
        return `จุดเด่นของคันนี้: ${strengths[0]}`;
    }
    if (tradeoffs.length > 0) {
        return `สิ่งที่ควรรู้: ${tradeoffs[0]}`;
    }
    return "ตรงกับเงื่อนไขหลักที่คุณระบุ";
}

function dataStatusFor(
    candidate: CandidateFilterResult,
    ranking: CandidateRankingResult | null,
    factors: string[]
): RecommendationDataStatus {
    if (!ranking) return "needs_verification";
    if (
        candidate.decisions.some((decision) => decision.status === "unknown")
    ) {
        return "needs_verification";
    }
    if (
        factors.length > 0 ||
        candidate.status === "needs_verification" ||
        ranking.rankingStatus === "needs_verification"
    ) {
        return "partial";
    }
    return "sufficient";
}

function buildItem(
    candidate: CandidateFilterResult,
    ranking: CandidateRankingResult | null,
    referenceCandidate: CandidateFilterResult | null,
    referenceRanking: CandidateRankingResult | null,
    activeFactors: Set<string>,
    searchProfile: Record<string, unknown>
): PresentedCar {
    const referenceScores = new Map(
        (referenceRanking?.factorScores ?? []).map((score) => [
            score.factor,
            score,
        ])
    );
    const comparisonPoints =
        referenceCandidate && referenceRanking
            ? (ranking?.factorScores ?? [])
                  .filter((score) => activeFactors.has(score.factor))
                  .map((score) => {
                      const reference = referenceScores.get(score.factor);
                      return reference
                          ? compareFactor(
                                score,
                                reference,
                                referenceRanking.rank ?? null
                            )
                          : null;
                  })
                  .filter((item): item is ComparisonPoint => item !== null)
            : [];
    const keyPoints = comparisonPoints.slice(0, 2);
    const strengths = keyPoints
        .filter((point) => point.favorable)
        .map((point) => point.text);
    const tradeoffs = keyPoints
        .filter((point) => !point.favorable)
        .map((point) => point.text);
    const factorsToVerify = missingFactors(candidate, ranking);
    const verificationItems = factorsToVerify.map(verificationText);
    const dataStatus = dataStatusFor(
        candidate,
        ranking,
        factorsToVerify
    );
    const customerReason = buildCustomerReason({
        candidate,
        searchProfile,
        strengths,
        tradeoffs,
    });
    const status =
        dataStatus === "sufficient" ? "ranked" : "needs_verification";
    const reason =
        comparisonPoints.length > 0
            ? "จัดอันดับจากปัจจัยที่คุณให้ความสำคัญ"
            : ranking
              ? "ผ่านเงื่อนไขที่ยืนยันไว้ แต่ปัจจัยหลักยังไม่มีความแตกต่างที่ชัดเจน"
              : "จัดอันดับจากข้อมูลที่มี ข้อมูลบางรายการยังต้องตรวจสอบเพิ่มเติม";
    const comparison =
        ranking?.rank !== null && ranking?.rank !== undefined
            ? `อยู่ในอันดับ ${ranking.rank} ของรถที่นำมาเปรียบเทียบรอบนี้`
            : "ยังไม่สามารถจัดอันดับอย่างมั่นใจได้";

    return {
        vehicleId: candidate.vehicleId,
        facts: candidate.facts,
        rank: ranking?.rank ?? null,
        previousRank: ranking?.previousRank ?? null,
        status,
        dataStatus,
        customerReason,
        reason,
        strengths,
        tradeoffs,
        verificationItems,
        cautions: verificationItems,
        comparison,
        image: {
            status: "unavailable",
            alt: candidate.facts.title
                ? `ยังไม่มีรูป ${candidate.facts.title} ในระบบ`
                : "ยังไม่มีรูปรถในระบบ",
        },
    };
}

export function buildRecommendationPresentation(
    snapshot: CarSearchSnapshot
): RecommendationPresentation {
    const requestProfile =
        snapshot.requestBody.profile &&
        typeof snapshot.requestBody.profile === "object" &&
        !Array.isArray(snapshot.requestBody.profile)
            ? (snapshot.requestBody.profile as Record<string, unknown>)
            : {};
    const ranking = snapshot.rankings[snapshot.rankings.length - 1] ?? null;
    const scores = new Map(
        (ranking?.candidateScores ?? []).map((score) => [score.vehicleId, score])
    );
    const candidatesById = new Map(
        snapshot.candidates.map((candidate) => [
            candidate.vehicleId,
            candidate,
        ])
    );
    const rankedScores = [...(ranking?.candidateScores ?? [])]
        .filter((score) => score.rank !== null)
        .sort((left, right) => (left.rank ?? Infinity) - (right.rank ?? Infinity));
    const activeFactors = new Set(
        (ranking?.weightSnapshot.weights ?? [])
            .filter((weight) => weight.weight > 0)
            .map((weight) => weight.factor)
    );
    if (activeFactors.size === 0) {
        rankedScores.forEach((score) =>
            score.factorScores.forEach((factor) => {
                if (
                    factor.appliedWeight !== null &&
                    factor.appliedWeight > 0
                ) activeFactors.add(factor.factor);
            })
        );
    }
    const candidates = snapshot.candidates.filter(
        (candidate) => candidate.status !== "excluded"
    );
    const items = candidates
        .map((candidate) => {
            const candidateRanking = scores.get(candidate.vehicleId) ?? null;
            const rankIndex = rankedScores.findIndex(
                (score) => score.vehicleId === candidate.vehicleId
            );
            const referenceRanking =
                rankIndex === 0
                    ? rankedScores[1] ?? null
                    : rankIndex > 0
                      ? rankedScores[0]
                      : null;
            const referenceCandidate = referenceRanking
                ? candidatesById.get(referenceRanking.vehicleId) ?? null
                : null;
            return buildItem(
                candidate,
                candidateRanking,
                referenceCandidate,
                referenceRanking,
                activeFactors,
                requestProfile
            );
        })
        .sort((left, right) => {
            if (left.rank === null && right.rank === null)
                return left.vehicleId.localeCompare(right.vehicleId);
            if (left.rank === null) return 1;
            if (right.rank === null) return -1;
            return left.rank - right.rank;
        });

    return {
        searchId: snapshot.searchId,
        scenarioId: snapshot.scenarioId ?? null,
        rankingRevision: ranking?.rankingRevision ?? null,
        ruleVersion: PRESENTATION_RULE_VERSION,
        status:
            items.length === 0
                ? "empty"
                : ranking
                  ? "ready"
                  : "ranking_fallback",
        items,
    };
}
