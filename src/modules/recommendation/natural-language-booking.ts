import type {
    CandidateFilterResult,
    CompleteRecommendationProfile,
    PendingBookingRequest,
} from "../../schema/recommendation-profile.schema.ts";

export type NaturalLanguageBookingAction =
    | { kind: "none" }
    | { kind: "request" }
    | { kind: "confirm" }
    | { kind: "cancel" };

export type BookingTargetResolution =
    | { kind: "target"; candidate: CandidateFilterResult }
    | { kind: "ambiguous"; candidates: CandidateFilterResult[] }
    | { kind: "none"; candidates: CandidateFilterResult[] };

function normalized(value: string): string {
    return value
        .normalize("NFKC")
        .toLocaleLowerCase("th-TH")
        .replace(/[\s,./_-]+/g, "");
}

function latestCandidates(
    profile: CompleteRecommendationProfile
): CandidateFilterResult[] {
    const snapshot = profile.activeCycle.searchSnapshots.at(-1);
    if (!snapshot) return [];
    return snapshot.candidates.filter(
        (candidate) => candidate.status !== "excluded"
    );
}

function rankFromMessage(message: string): number | null {
    const text = message.toLocaleLowerCase("th-TH");
    if (/(คันแรก|อันดับ\s*1|อันดับหนึ่ง|คันที่\s*1)/.test(text)) return 1;
    if (/(คันที่สอง|อันดับ\s*2|อันดับสอง|คันที่\s*2)/.test(text)) return 2;
    if (/(คันที่สาม|อันดับ\s*3|อันดับสาม|คันที่\s*3)/.test(text)) return 3;
    return null;
}

function candidateRank(
    profile: CompleteRecommendationProfile,
    vehicleId: string
): number | null {
    const ranking = profile.activeCycle.searchSnapshots.at(-1)?.rankings.at(-1);
    return (
        ranking?.candidateScores.find((item) => item.vehicleId === vehicleId)
            ?.rank ?? null
    );
}

export function classifyNaturalLanguageBooking(
    message: string,
    pending: PendingBookingRequest | null
): NaturalLanguageBookingAction {
    const text = message.trim().toLocaleLowerCase("th-TH");
    if (!text) return { kind: "none" };

    if (pending && /(ยืนยัน|ตกลง|ใช่|ได้เลย|จองเลย|confirm)/i.test(text)) {
        return { kind: "confirm" };
    }
    if (pending && /(ยกเลิก|ไม่จอง|เปลี่ยนใจ|cancel)/i.test(text)) {
        return { kind: "cancel" };
    }
    if (pending && rankFromMessage(message) !== null) {
        return { kind: "request" };
    }
    if (
        /(ขอ\s*)?จอง(รถ|คันนี้|คันแรก|คันที่\s*[123]|เลย)?/i.test(text) &&
        !/จองแล้ว/.test(text)
    ) {
        return { kind: "request" };
    }
    return { kind: "none" };
}

export function resolveBookingTarget(
    profile: CompleteRecommendationProfile,
    message: string
): BookingTargetResolution {
    const candidates = latestCandidates(profile);
    if (candidates.length === 0) return { kind: "none", candidates };

    const rank = rankFromMessage(message);
    if (rank !== null) {
        const ranked = candidates.find(
            (candidate) => candidateRank(profile, candidate.vehicleId) === rank
        );
        return ranked
            ? { kind: "target", candidate: ranked }
            : { kind: "none", candidates };
    }

    const messageText = normalized(message);
    const exactMatches = candidates.filter((candidate) => {
        const title = candidate.facts.title;
        if (!title) return false;
        const titleText = normalized(title);
        return titleText.length >= 4 && messageText.includes(titleText);
    });
    if (exactMatches.length === 1) {
        return { kind: "target", candidate: exactMatches[0] };
    }

    if (candidates.length === 1) {
        return { kind: "target", candidate: candidates[0] };
    }
    return { kind: "ambiguous", candidates };
}

export function pendingBookingRequestFor(params: {
    profile: CompleteRecommendationProfile;
    candidate: CandidateFilterResult;
    requestedAt: string;
}): PendingBookingRequest {
    const snapshot = params.profile.activeCycle.searchSnapshots.at(-1);
    if (!snapshot) throw new Error("booking candidate has no search snapshot");
    return {
        vehicleId: params.candidate.vehicleId,
        searchId: snapshot.searchId,
        cycleId: snapshot.cycleId,
        requestedAt: params.requestedAt,
    };
}

export function bookingCandidateLabel(candidate: CandidateFilterResult): string {
    const title = candidate.facts.title ?? "รถคันที่เลือก";
    const price = candidate.facts.price;
    return price === null
        ? title
        : `${title} ราคา ${price.toLocaleString("th-TH")} บาท`;
}
