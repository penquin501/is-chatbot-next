export type HumanReviewLabel = "pass" | "fail" | "needs_adjudication";

export type BlindReviewKeyEntry = {
    sampleId: string;
    provider: string;
    model: string;
    candidateId: string;
    callId: string;
    costThb: number | null;
    latencyMs: number | null;
};

export type HumanReviewEntry = {
    sampleId: string;
    itemId: string;
    runtimeRole: "intent" | "profile" | "sales" | "advisor";
    humanLabel: HumanReviewLabel;
};

export type RoleQualityMappingRow = {
    sampleId: string;
    itemId: string;
    provider: string;
    model: string;
    candidateId: string;
    runtimeRole: HumanReviewEntry["runtimeRole"];
    humanLabel: HumanReviewLabel;
    costThb: number | null;
    latencyMs: number | null;
};

export type RoleQualityAggregate = {
    provider: string;
    model: string;
    runtimeRole: HumanReviewEntry["runtimeRole"];
    reviewedSamples: number;
    passCount: number;
    failCount: number;
    needsAdjudicationCount: number;
    humanPassRate: number;
    costCoverageRate: number;
    latencyCoverageRate: number;
    evidenceStatus: "partial_human_review" | "insufficient";
    limitations: string[];
};

export function mapBlindHumanReview(params: {
    keyEntries: BlindReviewKeyEntry[];
    reviewEntries: HumanReviewEntry[];
}): RoleQualityMappingRow[] {
    const reviews = new Map<string, HumanReviewEntry>();
    for (const review of params.reviewEntries) {
        if (reviews.has(review.sampleId)) {
            throw new Error(`duplicate human review sample: ${review.sampleId}`);
        }
        reviews.set(review.sampleId, review);
    }

    const rows: RoleQualityMappingRow[] = [];
    for (const entry of params.keyEntries) {
        const review = reviews.get(entry.sampleId);
        if (!review) continue;
        if (!entry.provider || !entry.model || !entry.candidateId) {
            throw new Error(`incomplete blind key entry: ${entry.sampleId}`);
        }
        rows.push({
            sampleId: entry.sampleId,
            itemId: review.itemId,
            provider: entry.provider,
            model: entry.model,
            candidateId: entry.candidateId,
            runtimeRole: review.runtimeRole,
            humanLabel: review.humanLabel,
            costThb: entry.costThb,
            latencyMs: entry.latencyMs,
        });
    }
    return rows;
}

export function aggregateRoleQualityMapping(
    rows: RoleQualityMappingRow[],
): RoleQualityAggregate[] {
    const groups = new Map<string, RoleQualityMappingRow[]>();
    for (const row of rows) {
        const key = `${row.provider}:${row.model}:${row.runtimeRole}`;
        const group = groups.get(key) ?? [];
        group.push(row);
        groups.set(key, group);
    }

    return [...groups.values()]
        .map((group) => {
            const reviewedSamples = group.length;
            const passCount = group.filter((row) => row.humanLabel === "pass").length;
            const failCount = group.filter((row) => row.humanLabel === "fail").length;
            const needsAdjudicationCount = group.filter(
                (row) => row.humanLabel === "needs_adjudication",
            ).length;
            const costCoverageRate =
                group.filter((row) => row.costThb !== null).length / reviewedSamples;
            const latencyCoverageRate =
                group.filter((row) => row.latencyMs !== null).length / reviewedSamples;
            const limitations = [
                "เป็นผลจาก blind human-review sample ไม่ใช่ผลครบทุก evaluation item",
                "ยังไม่รวม intent/profile role ที่ไม่มี human-review sample ในชุดนี้",
            ];
            if (needsAdjudicationCount > 0) {
                limitations.push("ยังมี sample ที่ต้อง adjudication");
            }
            if (costCoverageRate < 1 || latencyCoverageRate < 1) {
                limitations.push("cost หรือ latency ของบาง sample ยังไม่ครบ");
            }
            const aggregate: RoleQualityAggregate = {
                provider: group[0].provider,
                model: group[0].model,
                runtimeRole: group[0].runtimeRole,
                reviewedSamples,
                passCount,
                failCount,
                needsAdjudicationCount,
                humanPassRate: passCount / reviewedSamples,
                costCoverageRate,
                latencyCoverageRate,
                evidenceStatus:
                    reviewedSamples > 0 &&
                    needsAdjudicationCount === 0 &&
                    costCoverageRate === 1 &&
                    latencyCoverageRate === 1
                        ? "partial_human_review"
                        : "insufficient",
                limitations,
            };
            return aggregate;
        })
        .sort(
            (left, right) =>
                left.provider.localeCompare(right.provider) ||
                left.model.localeCompare(right.model) ||
                left.runtimeRole.localeCompare(right.runtimeRole),
        );
}
