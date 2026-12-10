import {
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
    type PendingNumericClarification,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import {
    validateProfileExtractionProposal,
    type ValidatedProfileExtraction,
} from "./profile-extraction-result.schema.ts";

export const NUMERIC_CLARIFICATION_QUESTION_KEY = "numeric_clarification";
export const NUMERIC_CONTEXT_RULE_VERSION = "wp1a-numeric-context-1";

type NumericField =
    | "budgetMax"
    | "maxMileage"
    | "yearMin"
    | "yearMax"
    | "transmission";

export type NumericContextDecision =
    | { kind: "proceed"; profile: CompleteRecommendationProfile }
    | {
          kind: "clarify";
          profile: CompleteRecommendationProfile;
          message: string;
      }
    | {
          kind: "resolved";
          profile: CompleteRecommendationProfile;
          proposal: ValidatedProfileExtraction;
      };

function normalized(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("th-TH");
}

function numberFrom(value: string): number | null {
    const match = value.match(/\d[\d,]*/);
    if (!match) return null;
    const parsed = Number(match[0].replaceAll(",", ""));
    return Number.isFinite(parsed) ? parsed : null;
}

function numericOnly(message: string): { raw: string; value: number } | null {
    const match = message.trim().match(/^(\d[\d,]*)$/);
    if (!match) return null;
    const value = Number(match[1].replaceAll(",", ""));
    return Number.isFinite(value) ? { raw: match[1], value } : null;
}

function plausibleVehicleYear(value: number): boolean {
    return value >= 1950 && value <= new Date().getFullYear() + 1;
}

function topicFromQuestion(question: string): NumericField | null {
    const text = normalized(question);
    if (/(เลขไมล์|กิโลเมตร|กม\.)/.test(text)) return "maxMileage";
    if (/(งบ|ราคา.*สูงสุด|บาท)/.test(text)) return "budgetMax";
    if (/(ปีรถ|ช่วงปี|ปีไหน)/.test(text)) return "yearMin";
    return null;
}

function abnormalMileage(
    value: number,
    profile: CompleteRecommendationProfile
): boolean {
    const knownMileage = profile.activeCycle.searchSnapshots.flatMap((snapshot) =>
        snapshot.candidates.flatMap((candidate) =>
            candidate.facts.mileageKm === null
                ? []
                : [candidate.facts.mileageKm]
        )
    );
    if (knownMileage.length === 0) {
        return profile.budgetMax !== null && value === profile.budgetMax;
    }
    return value > Math.max(...knownMileage) * 3;
}

function change(
    field: NumericField,
    value: number | "auto" | "manual",
    evidenceText: string,
    previousValue: number | "auto" | "manual" | null,
    operation?: "add" | "update" | "remove"
) {
    return {
        operation:
            operation ??
            (previousValue === null ? ("add" as const) : ("update" as const)),
        field,
        previousValue,
        value,
        source: "explicit" as const,
        evidenceText,
        reason: "ตีความตัวเลขจากบริบทการสนทนาที่ชัดเจน",
    };
}

function proposalForChanges(
    message: string,
    profile: CompleteRecommendationProfile,
    changes: ReturnType<typeof change>[]
): ValidatedProfileExtraction {
    const legacyCriteria = {
        budgetMin: null,
        budgetMax: null as number | null,
        preferredBrands: [] as string[],
        avoidBrands: [] as string[],
        preferredBodyTypes: [] as string[],
        yearMin: null as number | null,
        yearMax: null as number | null,
        transmission: null as "auto" | "manual" | null,
        maxMileage: null as number | null,
    };
    changes.forEach((item) => {
        if (item.field === "budgetMax" && typeof item.value === "number")
            legacyCriteria.budgetMax = item.value;
        if (item.field === "maxMileage" && typeof item.value === "number")
            legacyCriteria.maxMileage = item.value;
        if (item.field === "yearMin" && typeof item.value === "number")
            legacyCriteria.yearMin = item.value;
        if (item.field === "yearMax" && typeof item.value === "number")
            legacyCriteria.yearMax = item.value;
        if (item.field === "transmission")
            legacyCriteria.transmission = item.value as "auto" | "manual";
    });
    return validateProfileExtractionProposal(message, {
        conversationAction: "provide_info",
        changes,
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria,
    });
}

function withPending(
    profile: CompleteRecommendationProfile,
    pending: PendingNumericClarification | null,
    status: "asked" | "answered" | "skipped"
): CompleteRecommendationProfile {
    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            pendingNumericClarification: pending,
            questionState: {
                ...profile.activeCycle.questionState,
                [NUMERIC_CLARIFICATION_QUESTION_KEY]: status,
            },
        },
    };
}

function correctionBudget(
    profile: CompleteRecommendationProfile,
    mistakenValue: number
): number | null {
    const latest = [...profile.activeCycle.revisions]
        .reverse()
        .find(
            (revision) =>
                revision.field === "budgetMax" &&
                revision.value === mistakenValue &&
                typeof revision.previousValue === "number"
        );
    return typeof latest?.previousValue === "number"
        ? latest.previousValue
        : null;
}

export function interpretNumericContext(params: {
    message: string;
    previousQuestion?: string;
    profile: RecommendationProfile;
    now: string;
}): NumericContextDecision {
    const profile = adaptRecommendationProfile(params.profile);
    const message = params.message.trim();
    const text = normalized(message);
    const pending = profile.activeCycle.pendingNumericClarification;

    if (pending) {
        const field = /เลขไมล์|กิโลเมตร|กม\./.test(text)
            ? "maxMileage"
            : /งบ|บาท/.test(text)
              ? "budgetMax"
              : null;
        if (field) {
            const explicit = numberFrom(message) ?? pending.numericValue;
            const resolvedProfile = withPending(profile, null, "answered");
            const previousValue =
                field === "budgetMax"
                    ? resolvedProfile.budgetMax
                    : resolvedProfile.maxMileage;
            return {
                kind: "resolved",
                profile: resolvedProfile,
                proposal: proposalForChanges(message, resolvedProfile, [
                    change(field, explicit, message, previousValue),
                ]),
            };
        }
        return {
            kind: "proceed",
            profile: withPending(profile, null, "skipped"),
        };
    }

    const correctionValue = numberFrom(message);
    if (
        correctionValue !== null &&
        /ไม่ใช่/.test(text) &&
        /หมายถึง.*(?:เลขไมล์|กิโลเมตร|กม\.)/.test(text)
    ) {
        const changes = [
            change("maxMileage", correctionValue, message, profile.maxMileage),
        ];
        if (profile.budgetMax === correctionValue) {
            const restored = correctionBudget(profile, correctionValue);
            if (restored !== null) {
                changes.push(
                    change("budgetMax", restored, message, profile.budgetMax)
                );
            }
        }
        if (/(?:เกียร์\s*)?(?:auto|ออโต้|อัตโนมัติ)/i.test(message)) {
            changes.push(
                change(
                    "transmission",
                    "auto",
                    message,
                    profile.transmission
                )
            );
        } else if (/(?:เกียร์\s*)?(?:manual|ธรรมดา)/i.test(message)) {
            changes.push(
                change(
                    "transmission",
                    "manual",
                    message,
                    profile.transmission
                )
            );
        }
        return {
            kind: "resolved",
            profile,
            proposal: proposalForChanges(message, profile, changes),
        };
    }

    if (/^ปีไหนก็ได้(?:ครับ|ค่ะ|คะ)?$/.test(text)) {
        const changes = [];
        if (profile.yearMin !== null) {
            changes.push(
                change(
                    "yearMin",
                    profile.yearMin,
                    message,
                    profile.yearMin,
                    "remove"
                )
            );
        }
        if (profile.yearMax !== null) {
            changes.push(
                change(
                    "yearMax",
                    profile.yearMax,
                    message,
                    profile.yearMax,
                    "remove"
                )
            );
        }
        return changes.length === 0
            ? { kind: "proceed", profile }
            : {
                  kind: "resolved",
                  profile,
                  proposal: proposalForChanges(message, profile, changes),
              };
    }

    const yearRange = message.match(
        /^(?:ปี\s*)?(\d{4})\s*(?:-|–|ถึง)\s*(\d{4})(?:\s*ครับ|\s*ค่ะ|\s*คะ)?$/i
    );
    if (yearRange) {
        const yearMin = Number(yearRange[1]);
        const yearMax = Number(yearRange[2]);
        if (
            plausibleVehicleYear(yearMin) &&
            plausibleVehicleYear(yearMax) &&
            yearMin <= yearMax
        ) {
            return {
                kind: "resolved",
                profile,
                proposal: proposalForChanges(message, profile, [
                    change("yearMin", yearMin, message, profile.yearMin),
                    change("yearMax", yearMax, message, profile.yearMax),
                ]),
            };
        }
    }

    const exactYear = message.match(
        /^(?:เอา|ต้องเป็น)?\s*ปี\s*(\d{4})\s*(?:เท่านั้น|ปีเดียว)(?:\s*ครับ|\s*ค่ะ|\s*คะ)?$/i
    );
    if (exactYear) {
        const year = Number(exactYear[1]);
        if (plausibleVehicleYear(year)) {
            return {
                kind: "resolved",
                profile,
                proposal: proposalForChanges(message, profile, [
                    change("yearMin", year, message, profile.yearMin),
                    change("yearMax", year, message, profile.yearMax),
                ]),
            };
        }
    }

    const approximateYear = message.match(
        /^ประมาณ\s*(?:ปี\s*)?(\d{4})(?:\s*ครับ|\s*ค่ะ|\s*คะ)?$/i
    );
    if (approximateYear) {
        const year = Number(approximateYear[1]);
        if (plausibleVehicleYear(year)) {
            return {
                kind: "resolved",
                profile,
                proposal: proposalForChanges(message, profile, [
                    change("yearMin", year - 1, message, profile.yearMin),
                    change("yearMax", year + 1, message, profile.yearMax),
                ]),
            };
        }
    }

    const explicitMileage = message.match(
        /^(\d[\d,]*)\s*(?:กม\.?|กิโลเมตร)(?:\s*ครับ|\s*ค่ะ|\s*คะ)?$/i
    );
    if (explicitMileage) {
        const value = Number(explicitMileage[1].replaceAll(",", ""));
        return {
            kind: "resolved",
            profile,
            proposal: proposalForChanges(message, profile, [
                change("maxMileage", value, message, profile.maxMileage),
            ]),
        };
    }

    const explicitBudget = message.match(
        /^(\d[\d,]*)\s*บาท(?:\s*ครับ|\s*ค่ะ|\s*คะ)?$/i
    );
    if (explicitBudget) {
        const value = Number(explicitBudget[1].replaceAll(",", ""));
        return {
            kind: "resolved",
            profile,
            proposal: proposalForChanges(message, profile, [
                change("budgetMax", value, message, profile.budgetMax),
            ]),
        };
    }

    const only = numericOnly(message);
    if (!only) return { kind: "proceed", profile };

    if (plausibleVehicleYear(only.value)) {
        return {
            kind: "resolved",
            profile,
            proposal: proposalForChanges(message, profile, [
                change("yearMin", only.value, message, profile.yearMin),
            ]),
        };
    }

    const topic = topicFromQuestion(params.previousQuestion ?? "");
    if (
        topic &&
        !(topic === "maxMileage" && abnormalMileage(only.value, profile))
    ) {
        const previousValue =
            topic === "budgetMax"
                ? profile.budgetMax
                : topic === "maxMileage"
                  ? profile.maxMileage
                  : topic === "yearMax"
                    ? profile.yearMax
                    : topic === "transmission"
                      ? profile.transmission
                      : profile.yearMin;
        return {
            kind: "resolved",
            profile,
            proposal: proposalForChanges(message, profile, [
                change(topic, only.value, message, previousValue),
            ]),
        };
    }

    const pendingClarification: PendingNumericClarification = {
        rawValue: only.raw,
        numericValue: only.value,
        candidateFields: ["budgetMax", "maxMileage"],
        evidenceText: message,
        askedAt: params.now,
    };
    return {
        kind: "clarify",
        profile: withPending(profile, pendingClarification, "asked"),
        message: `ตัวเลข ${only.value.toLocaleString("th-TH")} ที่แจ้ง หมายถึงงบประมาณ ${only.value.toLocaleString("th-TH")} บาท หรือเลขไมล์ ${only.value.toLocaleString("th-TH")} กม. ครับ?`,
    };
}
