import { z } from "zod";

import {
    createDefaultRecommendationProfile,
    type CompleteRecommendationProfile,
    type MustHaveConstraint,
} from "../../../schema/recommendation-profile.schema.ts";
import {
    searchCandidatesForCycle,
    type CandidateSearchResult,
} from "../car-search.ts";
import {
    bookingIntentExposureSchema,
    type BookingIntentExposure,
} from "./booking-intent-contract.ts";
import type { SyntheticProfile } from "./synthetic-profile.schema.ts";

export const REAL_INVENTORY_EXPOSURE_VERSION =
    "wp5-real-inventory-exposure-v1";

const captureEntrySchema = z
    .object({
        profileId: z.string().min(1),
        status: z.enum(["ready", "insufficient_candidates", "failed"]),
        capturedAt: z.string().datetime(),
        apiTraceId: z.string().nullable(),
        rawCandidateCount: z.number().int().nonnegative(),
        exposure: bookingIntentExposureSchema.nullable(),
        error: z.string().nullable(),
    })
    .strict();

export const realInventoryDatasetSchema = z
    .object({
        schemaVersion: z.literal(REAL_INVENTORY_EXPOSURE_VERSION),
        datasetId: z.string().min(1),
        capturedAt: z.string().datetime(),
        source: z.literal("car-api"),
        entries: z.array(captureEntrySchema).min(1),
    })
    .strict();

export type RealInventoryDataset = z.infer<
    typeof realInventoryDatasetSchema
>;

function firstNumber(values: string[], pattern: RegExp): number | null {
    for (const value of values) {
        const match = value.match(pattern);
        if (match) {
            const parsed = Number(match[1].replace(/,/g, ""));
            if (Number.isFinite(parsed)) return parsed;
        }
    }
    return null;
}

function evidence(profile: SyntheticProfile, factor: string) {
    return {
        messageId: `synthetic-${profile.id}`,
        text: `${factor}: ${profile.userMessages.join(" ")}`,
    };
}

function constraint(
    profile: SyntheticProfile,
    factor: string,
    expectedValue: unknown
): MustHaveConstraint {
    return {
        factor,
        expectedValue,
        status: "explicit",
        evidence: [evidence(profile, factor)],
        reason: "locked synthetic-profile requirement",
    };
}

function bodyTypes(text: string): string[] {
    const values: string[] = [];
    if (/\b(suv|mpv)\b|เอสยูวี|รถครอบครัว/i.test(text)) values.push("mpv-suv");
    if (/\bsedan\b|รถเก๋ง/i.test(text)) values.push("sedan");
    if (/\bpickup\b|รถกระบะ|กระบะ/i.test(text)) values.push("pickup-truck");
    if (/\bhatchback\b|แฮตช์แบ็ก/i.test(text)) values.push("hatchback");
    return [...new Set(values)];
}

function brands(text: string): string[] {
    const known = [
        "toyota",
        "honda",
        "nissan",
        "mazda",
        "mitsubishi",
        "isuzu",
        "ford",
        "suzuki",
    ];
    return known.filter((brand) =>
        new RegExp(`(?:brand(?:s)?=)?\\b${brand}\\b`, "i").test(text)
    );
}

export function buildRealInventorySearchProfile(
    profile: SyntheticProfile,
    capturedAt: string
): CompleteRecommendationProfile {
    const base = createDefaultRecommendationProfile();
    const source = [
        ...profile.expectedUnderstanding,
        ...profile.priorities,
        ...profile.userMessages,
    ];
    const text = source.join(" ");
    const budgetMax = firstNumber(source, /budgetMax=(\d+)/i) ??
        firstNumber(source, /งบไม่เกิน\s*([\d,]+)/i);
    const budgetTarget = firstNumber(source, /budgetTarget=(\d+)/i) ??
        firstNumber(source, /งบประมาณ\s*([\d,]+)/i);
    const yearMin = firstNumber(source, /yearMin=(\d{4})/i) ??
        firstNumber(source, /ปี\s*(\d{4})\s*ขึ้นไป/i);
    const yearMax = firstNumber(source, /yearMax=(\d{4})/i);
    const maxMileage = firstNumber(source, /(?:mileageMax|maxMileage)=(\d+)/i) ??
        // ต้องมีหน่วย กม./km ต่อท้ายตัวเลข ป้องกันจับตัวเลขงบที่อยู่ใน
        // ประโยคเดียวกันหลังคำว่า "ไมล์"/"เลขไมล์" มาเข้าใจผิดเป็นไมล์
        firstNumber(source, /(?:ไมล์|เลขไมล์).*?ไม่เกิน\s*([\d,]+)\s*(?:กม\.?|km\.?)/i);
    const preferredBrands = brands(text);
    const preferredBodyTypes = bodyTypes(text);
    const transmission = /automatic|เกียร์ออโต้|ออโต้/i.test(text)
        ? "auto"
        : /manual|เกียร์ธรรมดา/i.test(text)
          ? "manual"
          : null;
    const mustHave: MustHaveConstraint[] = [];
    if (budgetMax !== null) {
        mustHave.push(constraint(profile, "budget", { maximum: budgetMax }));
    }
    if (yearMin !== null || yearMax !== null) {
        mustHave.push(
            constraint(profile, "year", {
                minimum: yearMin,
                maximum: yearMax,
            })
        );
    }
    if (maxMileage !== null) {
        mustHave.push(
            constraint(profile, "mileage", { maximum: maxMileage })
        );
    }
    if (transmission !== null) {
        mustHave.push(constraint(profile, "transmission", transmission));
    }

    return {
        ...base,
        budgetMax,
        preferredBrands,
        preferredBodyTypes,
        yearMin,
        yearMax,
        transmission,
        maxMileage,
        activeCycle: {
            ...base.activeCycle,
            cycleId: `real-inventory-${profile.id.toLowerCase()}`,
            status: "ready",
            startedAt: capturedAt,
            updatedAt: capturedAt,
            budget: {
                target: budgetTarget,
                maximum: budgetMax,
                currency: "THB",
                status: budgetMax !== null || budgetTarget !== null
                    ? "explicit"
                    : null,
                evidenceMessageIds: [`synthetic-${profile.id}`],
            },
            mustHave,
            rankingMode: "equal_weight",
            informationStatus: "partial",
        },
    };
}

function traceId(result: CandidateSearchResult): string | null {
    const value = result.snapshot.requestBody.traceId;
    return typeof value === "string" ? value : null;
}

export function toBookingIntentExposure(params: {
    profileId: string;
    result: CandidateSearchResult;
    capturedAt: string;
}): BookingIntentExposure | null {
    const latest = params.result.snapshot.rankings.at(-1);
    if (!latest) return null;
    const byId = new Map(
        params.result.snapshot.candidates.map((item) => [item.vehicleId, item])
    );
    const ranked = latest.candidateScores
        .filter((item) => item.rank !== null)
        .sort((left, right) => (left.rank ?? Infinity) - (right.rank ?? Infinity))
        .slice(0, 3);
    if (ranked.length < 3) return null;

    return bookingIntentExposureSchema.parse({
        exposureId:
            `wp5-real-exposure-${params.profileId.toLowerCase()}-${params.capturedAt}`,
        cycleId: params.result.snapshot.cycleId,
        shownAt: params.capturedAt,
        eligible: true,
        candidates: ranked.map((ranking, index) => {
            const candidate = byId.get(ranking.vehicleId);
            if (!candidate) {
                throw new Error(`Missing ranked candidate ${ranking.vehicleId}`);
            }
            const checks = candidate.decisions.length > 0
                ? candidate.decisions.map((decision) => ({
                      key: `must_have_${decision.factor}`,
                      status: decision.status,
                      evidence: decision.reason,
                  }))
                : [{
                      key: "inventory_eligibility",
                      status: candidate.status === "eligible"
                          ? "pass" as const
                          : "unknown" as const,
                      evidence: `backend filter status: ${candidate.status}`,
                  }];
            return {
                vehicleId: candidate.vehicleId,
                displayedRank: index + 1,
                mustHaveChecks: checks,
                criticalFacts: [
                    {
                        key: "price",
                        status: candidate.facts.price === null
                            ? "missing" as const
                            : "known" as const,
                        evidence: candidate.facts.price === null
                            ? "ไม่มีข้อมูลราคา"
                            : `ราคา ${candidate.facts.price} บาท`,
                    },
                    {
                        key: "mileage",
                        status: candidate.facts.mileageKm === null
                            ? "missing" as const
                            : "known" as const,
                        evidence: candidate.facts.mileageKm === null
                            ? "ไม่มีข้อมูลเลขไมล์"
                            : `เลขไมล์ ${candidate.facts.mileageKm} กม.`,
                    },
                ],
                preferenceEvidence: [
                    `rank_${index + 1}`,
                    `filter_status_${candidate.status}`,
                    `title_${candidate.facts.title ?? "unknown"}`,
                ],
            };
        }),
    });
}

export async function captureRealInventoryDataset(params: {
    profiles: SyntheticProfile[];
    datasetId: string;
    capturedAt: string;
    search?: typeof searchCandidatesForCycle;
}): Promise<RealInventoryDataset> {
    const search = params.search ?? searchCandidatesForCycle;
    const entries: RealInventoryDataset["entries"] = [];
    for (const profile of params.profiles) {
        try {
            const result = await search({
                sessionId: `evaluation-${profile.id.toLowerCase()}`,
                profile: buildRealInventorySearchProfile(
                    profile,
                    params.capturedAt
                ),
                limit: 50,
                sortBy: "relevance",
            }, {
                nowIso: () => params.capturedAt,
                createSearchId: () =>
                    `real-search-${profile.id.toLowerCase()}-${params.datasetId}`,
            });
            const exposure = toBookingIntentExposure({
                profileId: profile.id,
                result,
                capturedAt: params.capturedAt,
            });
            entries.push({
                profileId: profile.id,
                status: exposure ? "ready" : "insufficient_candidates",
                capturedAt: params.capturedAt,
                apiTraceId: traceId(result),
                rawCandidateCount: result.snapshot.rawCandidateCount,
                exposure,
                error: exposure ? null : "fewer than three ranked candidates",
            });
        } catch (error) {
            entries.push({
                profileId: profile.id,
                status: "failed",
                capturedAt: params.capturedAt,
                apiTraceId: null,
                rawCandidateCount: 0,
                exposure: null,
                error: error instanceof Error ? error.message : "capture failed",
            });
        }
    }
    return realInventoryDatasetSchema.parse({
        schemaVersion: REAL_INVENTORY_EXPOSURE_VERSION,
        datasetId: params.datasetId,
        capturedAt: params.capturedAt,
        source: "car-api",
        entries,
    });
}
