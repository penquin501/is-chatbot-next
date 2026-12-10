import {
    adaptRecommendationProfile,
    type RankingModelMetadata,
    type RankingWeight,
    type RankingWeightSnapshot,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";

export const WEIGHT_INFERENCE_PROMPT_VERSION = "wp1a-weight-1";

const FACTOR_ALIASES: Record<string, string> = {
    budget: "price",
    price: "price",
    affordability: "price",
    ราคา: "price",
    งบประมาณ: "price",
    year: "year",
    newness: "year",
    newer: "year",
    ปีรถ: "year",
    mileage: "mileage",
    "low mileage": "mileage",
    เลขไมล์: "mileage",
    ระยะทาง: "mileage",
    brand: "brand",
    ยี่ห้อ: "brand",
    "body type": "bodyType",
    bodytype: "bodyType",
    ประเภทรถ: "bodyType",
    transmission: "transmission",
    เกียร์: "transmission",
    fuel: "fuel",
    เชื้อเพลิง: "fuel",
};

export const SUPPORTED_RANKING_FACTORS = [
    "price",
    "year",
    "mileage",
    "brand",
    "bodyType",
    "transmission",
    "fuel",
] as const;

export type SupportedRankingFactor =
    (typeof SUPPORTED_RANKING_FACTORS)[number];

export type WeightProposal = {
    factor: string;
    rawWeight: number | null;
    status: "explicit" | "inferred";
    evidenceMessageIds: string[];
    reason: string;
};

export type WeightInferenceProvider = {
    provider: string;
    model: string;
    infer(input: {
        conversation: Array<{ messageId: string; text: string }>;
        availableFactors: string[];
    }): Promise<WeightProposal[]>;
};

export function canonicalRankingFactor(factor: string): string | null {
    const key = factor.trim().replace(/[_-]+/g, " ").toLocaleLowerCase("th-TH");
    return FACTOR_ALIASES[key] ?? null;
}

function equalWeights(
    factors: Array<Omit<RankingWeight, "weight">>
): RankingWeight[] {
    if (factors.length === 0) return [];
    const weight = 1 / factors.length;
    return factors.map((factor) => ({ ...factor, weight }));
}

function uniqueByFactor(weights: Array<Omit<RankingWeight, "weight"> & {
    proposedWeight: number | null;
}>): typeof weights {
    const result = new Map<string, (typeof weights)[number]>();
    weights.forEach((weight) => {
        if (!result.has(weight.factor)) result.set(weight.factor, weight);
    });
    return [...result.values()];
}

function discardProposedWeight(
    item: Omit<RankingWeight, "weight"> & { proposedWeight: number | null }
): Omit<RankingWeight, "weight"> {
    return {
        factor: item.factor,
        status: item.status,
        evidenceMessageIds: item.evidenceMessageIds,
        reason: item.reason,
    };
}

export function validateAndNormalizeWeights(params: {
    proposals: WeightProposal[];
    availableFactors: string[];
    mustHaveFactors?: string[];
    knownEvidenceMessageIds?: string[];
    metadata: RankingModelMetadata;
}): RankingWeightSnapshot {
    const available = new Set(params.availableFactors);
    const mustHave = new Set(
        (params.mustHaveFactors ?? [])
            .map(canonicalRankingFactor)
            .filter((factor): factor is string => factor !== null)
    );
    const knownEvidence = params.knownEvidenceMessageIds
        ? new Set(params.knownEvidenceMessageIds)
        : null;
    const unsupportedFactors: string[] = [];

    const accepted = uniqueByFactor(
        params.proposals.flatMap((proposal) => {
            const factor = canonicalRankingFactor(proposal.factor);
            const evidenceMessageIds = proposal.evidenceMessageIds.filter(
                (messageId) => !knownEvidence || knownEvidence.has(messageId)
            );
            const validWeight =
                proposal.rawWeight === null ||
                (Number.isFinite(proposal.rawWeight) &&
                    proposal.rawWeight >= 0 &&
                    proposal.rawWeight <= 1);

            if (
                !factor ||
                !available.has(factor) ||
                mustHave.has(factor) ||
                evidenceMessageIds.length === 0 ||
                !validWeight
            ) {
                unsupportedFactors.push(proposal.factor);
                return [];
            }

            return [{
                factor,
                proposedWeight: proposal.rawWeight,
                status: proposal.status,
                evidenceMessageIds,
                reason: proposal.reason,
            }];
        })
    );

    if (accepted.length === 0) {
        const nonMustHaveFactors = params.availableFactors.filter(
            (factor) => !mustHave.has(factor)
        );
        // ถ้าไม่มีปัจจัยความชอบอื่นเหลือเลย (ทุกปัจจัยที่มีข้อมูลถูกใช้เป็น
        // must-have หมด) ใช้ must-have เดิมเปรียบเทียบกันเองในกลุ่มที่ผ่าน
        // เกณฑ์แล้ว แทนที่จะไม่จัดอันดับให้ใครเลย
        const usableFactors =
            nonMustHaveFactors.length > 0
                ? nonMustHaveFactors
                : params.availableFactors;
        const fallbackFactors = usableFactors.map((factor) => ({
            factor,
            status: "inferred" as const,
            evidenceMessageIds: [],
            reason:
                nonMustHaveFactors.length > 0
                    ? "ใช้ปัจจัยที่ระบบมีข้อมูลเพื่อเปรียบเทียบแบบน้ำหนักเท่ากัน"
                    : "ไม่มีปัจจัยความชอบอื่นเหลือ ใช้เกณฑ์บังคับเดิมเปรียบเทียบกันเองในกลุ่มที่ผ่านเกณฑ์แล้ว",
        }));
        return {
            mode: fallbackFactors.length > 0 ? "equal_weight" : "comparison_only",
            weights: equalWeights(fallbackFactors),
            unsupportedFactors,
            fallbackReason:
                fallbackFactors.length === 0
                    ? "ไม่มีปัจจัยที่รองรับการให้คะแนน"
                    : nonMustHaveFactors.length > 0
                      ? "ไม่มีน้ำหนักที่มีหลักฐานและรองรับการให้คะแนนเพียงพอ"
                      : "ไม่มีปัจจัยความชอบอื่นเหลือ ใช้เกณฑ์บังคับเปรียบเทียบกันเองแทน",
            modelMetadata: params.metadata,
        };
    }

    if (accepted.some((item) => item.proposedWeight === null)) {
        return {
            mode: "equal_weight",
            weights: equalWeights(accepted.map(discardProposedWeight)),
            unsupportedFactors,
            fallbackReason: "หลักฐานไม่เพียงพอสำหรับจัดลำดับความสำคัญ",
            modelMetadata: params.metadata,
        };
    }

    const total = accepted.reduce(
        (sum, item) => sum + (item.proposedWeight ?? 0),
        0
    );
    if (total <= 0) {
        return {
            mode: "equal_weight",
            weights: equalWeights(accepted.map(discardProposedWeight)),
            unsupportedFactors,
            fallbackReason: "ผลรวมน้ำหนักจากโมเดลไม่สามารถใช้จัดอันดับได้",
            modelMetadata: params.metadata,
        };
    }

    return {
        mode: "personalized",
        weights: accepted.map(({ proposedWeight, ...weight }) => ({
            ...weight,
            weight: (proposedWeight ?? 0) / total,
        })),
        unsupportedFactors,
        fallbackReason: null,
        modelMetadata: params.metadata,
    };
}

export function buildWeightSnapshotFromProfile(params: {
    profile: RecommendationProfile;
    availableFactors: string[];
    provider?: string;
    fallbackModel?: string;
    fallbackPromptVersion?: string;
}): RankingWeightSnapshot {
    const profile = adaptRecommendationProfile(params.profile);
    const preferences = profile.activeCycle.preferences;
    const latestModel = preferences.find((item) => item.model)?.model;
    const latestPrompt = preferences.find((item) => item.promptVersion)?.promptVersion;

    return validateAndNormalizeWeights({
        proposals: preferences.map((preference) => ({
            factor: preference.factor,
            rawWeight: preference.weight,
            status:
                preference.status === "explicit" ? "explicit" : "inferred",
            evidenceMessageIds: preference.evidenceMessageIds,
            reason: preference.reason ?? "ตีความจากความต้องการในบทสนทนา",
        })),
        availableFactors: params.availableFactors,
        mustHaveFactors: profile.activeCycle.mustHave.map((item) => item.factor),
        metadata: {
            provider: params.provider ?? "profile-extraction",
            model: latestModel ?? params.fallbackModel ?? "unknown",
            promptVersion:
                latestPrompt ??
                params.fallbackPromptVersion ??
                WEIGHT_INFERENCE_PROMPT_VERSION,
        },
    });
}

export async function inferWeightSnapshot(params: {
    provider: WeightInferenceProvider;
    conversation: Array<{ messageId: string; text: string }>;
    availableFactors: string[];
    mustHaveFactors?: string[];
}): Promise<RankingWeightSnapshot> {
    const proposals = await params.provider.infer({
        conversation: params.conversation,
        availableFactors: params.availableFactors,
    });
    return validateAndNormalizeWeights({
        proposals,
        availableFactors: params.availableFactors,
        mustHaveFactors: params.mustHaveFactors,
        knownEvidenceMessageIds: params.conversation.map((item) => item.messageId),
        metadata: {
            provider: params.provider.provider,
            model: params.provider.model,
            promptVersion: WEIGHT_INFERENCE_PROMPT_VERSION,
        },
    });
}
