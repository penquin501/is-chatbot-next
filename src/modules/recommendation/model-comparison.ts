import type {
    CarSearchSnapshot,
    RankingSnapshot,
    RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import {
    availableRankingFactors,
    rankSearchSnapshot,
} from "./candidate-ranking.ts";
import {
    inferWeightSnapshot,
    type WeightInferenceProvider,
} from "./weight-inference.ts";

export type ModelComparisonRun = {
    provider: string;
    model: string;
    status: "completed" | "failed";
    latencyMs: number;
    inputTokens: number | null;
    outputTokens: number | null;
    estimatedCost: number | null;
    error: string | null;
    ranking: RankingSnapshot | null;
};

export type ModelPairAgreement = {
    left: string;
    right: string;
    topOneAgreement: boolean;
    rankCorrelation: number | null;
};

export type ModelComparisonResult = {
    searchId: string;
    runs: ModelComparisonRun[];
    agreements: ModelPairAgreement[];
};

function rankedIds(ranking: RankingSnapshot): string[] {
    return ranking.candidateScores
        .filter((item) => item.rank !== null)
        .sort((left, right) => (left.rank ?? Infinity) - (right.rank ?? Infinity))
        .map((item) => item.vehicleId);
}

function rankCorrelation(
    left: RankingSnapshot,
    right: RankingSnapshot
): number | null {
    const leftIds = rankedIds(left);
    const rightRanks = new Map(
        rankedIds(right).map((vehicleId, index) => [vehicleId, index + 1])
    );
    const common = leftIds.filter((vehicleId) => rightRanks.has(vehicleId));
    if (common.length < 2) return null;

    const squaredDifference = common.reduce((sum, vehicleId, index) => {
        const difference = index + 1 - (rightRanks.get(vehicleId) ?? 0);
        return sum + difference * difference;
    }, 0);
    const n = common.length;
    return 1 - (6 * squaredDifference) / (n * (n * n - 1));
}

export async function compareRankingModels(params: {
    providers: WeightInferenceProvider[];
    conversation: Array<{ messageId: string; text: string }>;
    profile: RecommendationProfile;
    searchSnapshot: CarSearchSnapshot;
    rankedAt: string;
    nowMs?: () => number;
}): Promise<ModelComparisonResult> {
    const nowMs = params.nowMs ?? Date.now;
    const availableFactors = availableRankingFactors(
        params.profile,
        params.searchSnapshot.candidates
    );
    const runs = await Promise.all(
        params.providers.map(async (provider): Promise<ModelComparisonRun> => {
            const startedAt = nowMs();
            try {
                const weights = await inferWeightSnapshot({
                    provider,
                    conversation: params.conversation,
                    availableFactors,
                });
                const ranking = rankSearchSnapshot({
                    profile: params.profile,
                    searchSnapshot: params.searchSnapshot,
                    weightSnapshot: weights,
                    rankedAt: params.rankedAt,
                }).ranking;
                return {
                    provider: provider.provider,
                    model: provider.model,
                    status: "completed",
                    latencyMs: Math.max(0, nowMs() - startedAt),
                    inputTokens: null,
                    outputTokens: null,
                    estimatedCost: null,
                    error: null,
                    ranking,
                };
            } catch (error) {
                return {
                    provider: provider.provider,
                    model: provider.model,
                    status: "failed",
                    latencyMs: Math.max(0, nowMs() - startedAt),
                    inputTokens: null,
                    outputTokens: null,
                    estimatedCost: null,
                    error:
                        error instanceof Error
                            ? error.message
                            : "model comparison failed",
                    ranking: null,
                };
            }
        })
    );

    const completed = runs.filter(
        (run): run is ModelComparisonRun & { ranking: RankingSnapshot } =>
            run.ranking !== null
    );
    const agreements: ModelPairAgreement[] = [];
    for (let leftIndex = 0; leftIndex < completed.length; leftIndex += 1) {
        for (
            let rightIndex = leftIndex + 1;
            rightIndex < completed.length;
            rightIndex += 1
        ) {
            const left = completed[leftIndex];
            const right = completed[rightIndex];
            agreements.push({
                left: `${left.provider}:${left.model}`,
                right: `${right.provider}:${right.model}`,
                topOneAgreement:
                    rankedIds(left.ranking)[0] === rankedIds(right.ranking)[0],
                rankCorrelation: rankCorrelation(left.ranking, right.ranking),
            });
        }
    }

    return {
        searchId: params.searchSnapshot.searchId,
        runs,
        agreements,
    };
}
