import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    buildWeightSnapshotFromProfile,
    inferWeightSnapshot,
    validateAndNormalizeWeights,
} from "./weight-inference.ts";

const metadata = {
    provider: "mock",
    model: "mock-model",
    promptVersion: "test",
};

test("normalizes evidence-backed model weights to one", () => {
    const result = validateAndNormalizeWeights({
        proposals: [
            {
                factor: "ราคา",
                rawWeight: 0.6,
                status: "explicit",
                evidenceMessageIds: ["m1"],
                reason: "ผู้ใช้เน้นงบ",
            },
            {
                factor: "เลขไมล์",
                rawWeight: 0.2,
                status: "inferred",
                evidenceMessageIds: ["m1"],
                reason: "ผู้ใช้ต้องการใช้งานยาว",
            },
        ],
        availableFactors: ["price", "mileage"],
        knownEvidenceMessageIds: ["m1"],
        metadata,
    });

    assert.equal(result.mode, "personalized");
    assert.ok(Math.abs(result.weights[0].weight - 0.75) < 1e-12);
    assert.ok(Math.abs(result.weights[1].weight - 0.25) < 1e-12);
});

test("uses equal weights when importance cannot be resolved", () => {
    const result = validateAndNormalizeWeights({
        proposals: [
            {
                factor: "price",
                rawWeight: null,
                status: "explicit",
                evidenceMessageIds: ["m1"],
                reason: "ไม่ระบุลำดับ",
            },
            {
                factor: "year",
                rawWeight: null,
                status: "explicit",
                evidenceMessageIds: ["m1"],
                reason: "ไม่ระบุลำดับ",
            },
        ],
        availableFactors: ["price", "year"],
        knownEvidenceMessageIds: ["m1"],
        metadata,
    });

    assert.equal(result.mode, "equal_weight");
    assert.deepEqual(result.weights.map((item) => item.weight), [0.5, 0.5]);
});

test("rejects unknown evidence and unsupported factors", () => {
    const result = validateAndNormalizeWeights({
        proposals: [
            {
                factor: "ขับสนุก",
                rawWeight: 1,
                status: "inferred",
                evidenceMessageIds: ["invented"],
                reason: "ไม่มีหลักฐาน",
            },
        ],
        availableFactors: ["price", "year"],
        knownEvidenceMessageIds: ["m1"],
        metadata,
    });

    assert.equal(result.mode, "equal_weight");
    assert.deepEqual(result.weights.map((item) => item.factor), ["price", "year"]);
    assert.deepEqual(result.unsupportedFactors, ["ขับสนุก"]);
});

test("does not reuse a must-have factor as a ranking preference", () => {
    const result = validateAndNormalizeWeights({
        proposals: [
            {
                factor: "price",
                rawWeight: 1,
                status: "explicit",
                evidenceMessageIds: ["m1"],
                reason: "ห้ามเกินงบ",
            },
        ],
        availableFactors: ["price", "year"],
        mustHaveFactors: ["budget"],
        knownEvidenceMessageIds: ["m1"],
        metadata,
    });

    assert.deepEqual(result.weights.map((item) => item.factor), ["year"]);
});

test("builds a snapshot from existing extraction preferences without a second AI call", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.preferences = [
        {
            factor: "price",
            weight: 1,
            status: "explicit",
            evidenceMessageIds: ["m1"],
            reason: "งบสำคัญ",
            model: "extractor",
            promptVersion: "extract-v1",
            calculatedAt: "2026-07-24T00:00:00.000Z",
        },
    ];
    const result = buildWeightSnapshotFromProfile({
        profile,
        availableFactors: ["price", "year"],
    });

    assert.equal(result.modelMetadata.model, "extractor");
    assert.equal(result.weights[0].factor, "price");
});

test("does not add unmentioned factors beside explicit price and mileage preferences", () => {
    const profile = createDefaultRecommendationProfile();
    profile.preferredBrands = ["honda"];
    profile.preferredBodyTypes = ["sedan"];
    profile.activeCycle.preferences = ["price", "mileage"].map((factor) => ({
        factor,
        weight: 0.5,
        status: "explicit",
        evidenceMessageIds: ["m1"],
        reason: "ราคาและเลขไมล์สำคัญ",
        model: "extractor",
        promptVersion: "extract-v1",
        calculatedAt: "2026-07-24T00:00:00.000Z",
    }));

    const result = buildWeightSnapshotFromProfile({
        profile,
        availableFactors: ["price", "year", "mileage", "brand", "bodyType"],
    });

    assert.equal(result.mode, "personalized");
    assert.deepEqual(
        result.weights.map((item) => item.factor),
        ["price", "mileage"]
    );
});

test("provider inference validates evidence ids from the supplied conversation", async () => {
    const result = await inferWeightSnapshot({
        provider: {
            provider: "mock-provider",
            model: "mock-a",
            infer: async () => [
                {
                    factor: "price",
                    rawWeight: 1,
                    status: "explicit",
                    evidenceMessageIds: ["m1"],
                    reason: "ผู้ใช้เน้นงบ",
                },
            ],
        },
        conversation: [{ messageId: "m1", text: "ขอเน้นงบ" }],
        availableFactors: ["price"],
    });

    assert.equal(result.modelMetadata.provider, "mock-provider");
    assert.equal(result.weights[0].evidenceMessageIds[0], "m1");
});
