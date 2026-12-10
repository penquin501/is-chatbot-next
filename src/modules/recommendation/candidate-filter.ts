import type {
    CandidateConstraintDecision,
    CandidateFactSnapshot,
    CandidateFilterResult,
    CompleteRecommendationProfile,
    MustHaveConstraint,
} from "../../schema/recommendation-profile.schema.ts";
import type { CarCandidate } from "../../types/car.ts";

export const CANDIDATE_FILTERING_RULE_VERSION = "wp1a-filter-2";

function text(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== ""
        ? value.trim()
        : null;
}

function number(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function positiveNumber(value: unknown): number | null {
    const parsed = number(value);
    return parsed !== null && parsed > 0 ? parsed : null;
}

function strings(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
}

export function snapshotCandidate(candidate: CarCandidate): CandidateFactSnapshot {
    return {
        carId: text(candidate.carId) ?? "",
        saleStatusId:
            typeof candidate.saleStatusId === "number" &&
            Number.isInteger(candidate.saleStatusId) &&
            candidate.saleStatusId >= 1 &&
            candidate.saleStatusId <= 8
                ? candidate.saleStatusId
                : null,
        saleStatusName: text(candidate.saleStatusName),
        title: text(candidate.title),
        price: number(candidate.price),
        year: number(candidate.year),
        // The inventory currently uses 0 for some unknown mileage values.
        // Treat it as missing so it cannot outrank a verified low-mileage car.
        mileageKm: positiveNumber(candidate.mileageKm),
        bodyType: text(candidate.bodyType),
        brand: text(candidate.brand),
        model: text(candidate.model),
        fuel: text(candidate.fuel),
        transmission: text(candidate.transmission),
        features: strings(candidate.features),
        highlights: strings(candidate.highlights),
    };
}

function normalized(value: string): string {
    const lowered = value.trim().toLocaleLowerCase("th-TH");
    if (lowered.startsWith("auto") || lowered.includes("ออโต้")) return "auto";
    if (lowered.startsWith("man") || lowered.includes("ธรรมดา")) return "manual";
    return lowered;
}

function expectedRange(
    value: unknown,
    singleValueBound: "minimum" | "maximum"
): { minimum: number | null; maximum: number | null } {
    if (typeof value === "number") {
        return singleValueBound === "minimum"
            ? { minimum: value, maximum: null }
            : { minimum: null, maximum: value };
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return { minimum: null, maximum: null };
    }
    const record = value as Record<string, unknown>;
    return {
        minimum: number(record.minimum ?? record.min),
        maximum: number(record.maximum ?? record.max),
    };
}

function numericDecision(
    constraint: MustHaveConstraint,
    actualValue: number | null,
    singleValueBound: "minimum" | "maximum"
): CandidateConstraintDecision {
    const range = expectedRange(constraint.expectedValue, singleValueBound);
    if (actualValue === null || (range.minimum === null && range.maximum === null)) {
        return {
            factor: constraint.factor,
            status: "unknown",
            expectedValue: constraint.expectedValue,
            actualValue,
            reason:
                actualValue === null
                    ? "candidate data is missing"
                    : "constraint value cannot be evaluated deterministically",
        };
    }
    const passed =
        (range.minimum === null || actualValue >= range.minimum) &&
        (range.maximum === null || actualValue <= range.maximum);
    return {
        factor: constraint.factor,
        status: passed ? "pass" : "fail",
        expectedValue: constraint.expectedValue,
        actualValue,
        reason: passed
            ? "candidate value satisfies the explicit constraint"
            : "candidate value violates the explicit constraint",
    };
}

function textDecision(
    constraint: MustHaveConstraint,
    actualValue: string | null
): CandidateConstraintDecision {
    const expectedValues = Array.isArray(constraint.expectedValue)
        ? constraint.expectedValue
              .map(text)
              .filter((item): item is string => item !== null)
        : [text(constraint.expectedValue)].filter(
              (item): item is string => item !== null
          );
    if (actualValue === null || expectedValues.length === 0) {
        return {
            factor: constraint.factor,
            status: "unknown",
            expectedValue: constraint.expectedValue,
            actualValue,
            reason:
                actualValue === null
                    ? "candidate data is missing"
                    : "constraint value cannot be evaluated deterministically",
        };
    }
    const passed = expectedValues.some(
        (expected) => normalized(actualValue) === normalized(expected)
    );
    return {
        factor: constraint.factor,
        status: passed ? "pass" : "fail",
        expectedValue: constraint.expectedValue,
        actualValue,
        reason: passed
            ? "candidate value matches the explicit constraint"
            : "candidate value does not match the explicit constraint",
    };
}

function excludedTextDecision(
    constraint: MustHaveConstraint,
    actualValue: string | null
): CandidateConstraintDecision {
    const decision = textDecision(constraint, actualValue);
    if (decision.status === "unknown") return decision;
    const passed = decision.status === "fail";
    return {
        ...decision,
        status: passed ? "pass" : "fail",
        reason: passed
            ? "candidate value is outside the explicitly avoided alternatives"
            : "candidate value matches an explicitly avoided alternative",
    };
}

function featureDecision(
    constraint: MustHaveConstraint,
    features: string[]
): CandidateConstraintDecision {
    const expected = text(constraint.expectedValue);
    if (expected === null || features.length === 0) {
        return {
            factor: constraint.factor,
            status: "unknown",
            expectedValue: constraint.expectedValue,
            actualValue: features,
            reason:
                features.length === 0
                    ? "candidate feature data is missing"
                    : "constraint value cannot be evaluated deterministically",
        };
    }
    const passed = features.some(
        (feature) => normalized(feature) === normalized(expected)
    );
    return {
        factor: constraint.factor,
        status: passed ? "pass" : "fail",
        expectedValue: constraint.expectedValue,
        actualValue: features,
        reason: passed
            ? "candidate features contain the explicit requirement"
            : "candidate features do not contain the explicit requirement",
    };
}

function evaluateConstraint(
    constraint: MustHaveConstraint,
    facts: CandidateFactSnapshot
): CandidateConstraintDecision {
    const factor = normalized(constraint.factor).replace(/[\s_-]+/g, "");
    if (["price", "budget", "ราคา", "งบ"].includes(factor)) {
        return numericDecision(constraint, facts.price, "maximum");
    }
    if (["year", "ปี", "ปีรถ"].includes(factor)) {
        return numericDecision(constraint, facts.year, "minimum");
    }
    if (["mileage", "mileagekm", "เลขไมล์", "ระยะทาง"].includes(factor)) {
        return numericDecision(constraint, facts.mileageKm, "maximum");
    }
    if (["brand", "ยี่ห้อ"].includes(factor)) {
        return textDecision(constraint, facts.brand);
    }
    if (["avoidbrand", "ยี่ห้อที่ไม่ต้องการ"].includes(factor)) {
        return excludedTextDecision(constraint, facts.brand);
    }
    if (["bodytype", "ประเภทรถ", "ตัวถัง"].includes(factor)) {
        return textDecision(constraint, facts.bodyType);
    }
    if (["transmission", "เกียร์"].includes(factor)) {
        return textDecision(constraint, facts.transmission);
    }
    if (["fuel", "เชื้อเพลิง"].includes(factor)) {
        return textDecision(constraint, facts.fuel);
    }
    if (["feature", "features", "อุปกรณ์"].includes(factor)) {
        return featureDecision(constraint, facts.features);
    }
    return {
        factor: constraint.factor,
        status: "unknown",
        expectedValue: constraint.expectedValue,
        actualValue: null,
        reason: "factor is not supported by the deterministic filtering rule",
    };
}

export function filterCandidate(
    candidate: CarCandidate,
    constraints: MustHaveConstraint[]
): CandidateFilterResult {
    const facts = snapshotCandidate(candidate);
    const decisions = constraints.map((constraint) =>
        evaluateConstraint(constraint, facts)
    );
    const status = decisions.some((decision) => decision.status === "fail")
        ? "excluded"
        : decisions.some((decision) => decision.status === "unknown")
          ? "needs_verification"
          : "eligible";
    return {
        vehicleId: facts.carId,
        status,
        facts,
        decisions,
    };
}

export function filterCandidates(
    candidates: CarCandidate[],
    profile: CompleteRecommendationProfile,
    options: { currentYear?: number } = {}
): {
    eligible: CandidateFilterResult[];
    excluded: CandidateFilterResult[];
    needsVerification: CandidateFilterResult[];
    all: CandidateFilterResult[];
} {
    const currentYear = options.currentYear ?? new Date().getFullYear();
    const suspiciousPriceFloor = robustSuspiciousPriceFloor(
        candidates.map((candidate) => number(candidate.price))
    );
    const all = candidates.map((candidate) => {
        const result = filterCandidate(
            candidate,
            buildEffectiveConstraints(profile)
        );
        const decisions = [...result.decisions];
        if (result.facts.year !== null && result.facts.year > currentYear) {
            decisions.push({
                factor: "year",
                status: "fail",
                expectedValue: { maximum: currentYear },
                actualValue: result.facts.year,
                reason: "candidate year is later than the current year",
            });
        }
        if (
            suspiciousPriceFloor !== null &&
            result.facts.price !== null &&
            result.facts.price < suspiciousPriceFloor
        ) {
            decisions.push({
                factor: "price",
                status: "unknown",
                expectedValue: { minimumDataQualityPrice: suspiciousPriceFloor },
                actualValue: result.facts.price,
                reason: "candidate price is a robust low outlier in this result set",
            });
        }
        return {
            ...result,
            decisions,
            status: decisions.some((decision) => decision.status === "fail")
                ? "excluded" as const
                : decisions.some(
                      (decision) => decision.status === "unknown"
                  )
                  ? "needs_verification" as const
                  : "eligible" as const,
        };
    });
    return {
        eligible: all.filter((candidate) => candidate.status === "eligible"),
        excluded: all.filter((candidate) => candidate.status === "excluded"),
        needsVerification: all.filter(
            (candidate) => candidate.status === "needs_verification"
        ),
        all,
    };
}

function quantile(sorted: number[], position: number): number {
    const index = (sorted.length - 1) * position;
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    if (lower === upper) return sorted[lower];
    const fraction = index - lower;
    return sorted[lower] + (sorted[upper] - sorted[lower]) * fraction;
}

function robustSuspiciousPriceFloor(
    values: Array<number | null>
): number | null {
    const logs = values
        .filter(
            (value): value is number =>
                value !== null && Number.isFinite(value) && value > 0
        )
        .map(Math.log)
        .sort((left, right) => left - right);
    if (logs.length < 4) return null;
    const firstQuartile = quantile(logs, 0.25);
    const thirdQuartile = quantile(logs, 0.75);
    const interquartileRange = thirdQuartile - firstQuartile;
    if (interquartileRange <= 0) return null;
    return Math.exp(firstQuartile - 1.5 * interquartileRange);
}

function derivedConstraint(
    factor: string,
    expectedValue: unknown
): MustHaveConstraint {
    return {
        factor,
        expectedValue,
        status: "explicit",
        evidence: [],
        reason: "confirmed recommendation-profile criterion",
    };
}

export function buildEffectiveConstraints(
    profile: CompleteRecommendationProfile
): MustHaveConstraint[] {
    const constraints = [...profile.activeCycle.mustHave];
    const softFields = new Set(
        profile.activeCycle.wishlistSoftPreferenceFields
    );
    const existing = new Set(
        constraints.map((item) =>
            normalized(item.factor).replace(/[\s_-]+/g, "")
        )
    );
    const add = (factor: string, expectedValue: unknown) => {
        const key = normalized(factor).replace(/[\s_-]+/g, "");
        if (!existing.has(key)) {
            existing.add(key);
            constraints.push(derivedConstraint(factor, expectedValue));
        }
    };

    if (profile.budgetMin !== null || profile.budgetMax !== null) {
        add("budget", {
            minimum: profile.budgetMin,
            maximum: profile.budgetMax,
        });
    }
    if (
        !softFields.has("yearMin") &&
        !softFields.has("yearMax") &&
        (profile.yearMin !== null || profile.yearMax !== null)
    ) {
        add("year", {
            minimum: profile.yearMin,
            maximum: profile.yearMax,
        });
    }
    if (
        !softFields.has("maxMileage") &&
        profile.maxMileage !== null
    )
        add("mileage", profile.maxMileage);
    if (
        !softFields.has("transmission") &&
        profile.transmission !== null
    )
        add("transmission", profile.transmission);
    if (
        !softFields.has("preferredBrands") &&
        profile.preferredBrands.length > 0
    )
        add("brand", profile.preferredBrands);
    if (profile.avoidBrands.length > 0)
        add("avoidBrand", profile.avoidBrands);
    if (
        !softFields.has("preferredBodyTypes") &&
        profile.preferredBodyTypes.length > 0
    )
        add("bodyType", profile.preferredBodyTypes);

    return constraints;
}
