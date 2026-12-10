import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    SALES_READINESS_BONUS,
    isSalesReady,
    rankSearchSnapshot,
    rerankLatestSearchSnapshot,
} from "./candidate-ranking.ts";

function candidate(carId, overrides = {}, status = "eligible") {
    return {
        vehicleId: carId,
        status,
        facts: {
            carId,
            title: carId,
            price: 500000,
            year: 2020,
            mileageKm: 50000,
            bodyType: "sedan",
            brand: "Honda",
            model: "Civic",
            fuel: null,
            transmission: "automatic",
            features: [],
            highlights: [],
            ...overrides,
        },
        decisions: [],
    };
}

function fixture(candidates) {
    return {
        searchId: "search-1",
        cycleId: "cycle-1",
        searchedAt: "2026-07-24T00:00:00.000Z",
        filteringRuleVersion: "test",
        requestBody: {},
        rawCandidateCount: candidates.length,
        candidates,
        rankings: [],
    };
}

function profile() {
    const value = createDefaultRecommendationProfile();
    value.activeCycle.cycleId = "cycle-1";
    value.activeCycle.budget.target = 500000;
    value.budgetMax = 500000;
    value.activeCycle.preferences = [
        {
            factor: "price",
            weight: 0.8,
            status: "explicit",
            evidenceMessageIds: ["m1"],
            reason: "ราคาเป็นหลัก",
            model: "mock",
            promptVersion: "test",
            calculatedAt: "2026-07-24T00:00:00.000Z",
        },
        {
            factor: "mileage",
            weight: 0.2,
            status: "explicit",
            evidenceMessageIds: ["m1"],
            reason: "เลขไมล์รองลงมา",
            model: "mock",
            promptVersion: "test",
            calculatedAt: "2026-07-24T00:00:00.000Z",
        },
    ];
    return value;
}

test("รถข้อมูลครบได้แต้มความพร้อมขายเพิ่ม", () => {
    const complete = candidate("complete", { fuel: "diesel" });
    const incomplete = candidate("incomplete"); // fuel = null ตาม fixture

    assert.equal(isSalesReady(complete.facts), true);
    assert.equal(isSalesReady(incomplete.facts), false);

    const result = rankSearchSnapshot({
        profile: profile(),
        searchSnapshot: fixture([complete, incomplete]),
    });
    const byId = new Map(
        result.ranking.candidateScores.map((score) => [
            score.vehicleId,
            score,
        ])
    );

    // สองคันนี้ข้อมูลอื่นเหมือนกันหมด ต่างกันแค่เชื้อเพลิง
    assert.equal(
        Math.round(
            (byId.get("complete").totalScore -
                byId.get("incomplete").totalScore) *
                1000
        ) / 1000,
        SALES_READINESS_BONUS
    );
    assert.equal(byId.get("complete").rank, 1);
});

test("แต้มความพร้อมขายต้องไม่กลบเงื่อนไขที่ลูกค้าให้ความสำคัญ", () => {
    // ลูกค้าบอกเพดานงบ (ยิ่งถูกยิ่งดี) และเน้นราคาเป็นหลัก
    // รถที่ถูกกว่ามากแต่ข้อมูลไม่ครบ ต้องยังชนะรถแพงกว่าที่ข้อมูลครบ
    const current = createDefaultRecommendationProfile();
    current.activeCycle.cycleId = "cycle-1";
    current.activeCycle.budget.maximum = 600000;
    current.budgetMax = 600000;
    current.activeCycle.preferences = [
        {
            factor: "price",
            weight: 1,
            status: "explicit",
            evidenceMessageIds: ["m1"],
            reason: "ราคาสำคัญที่สุด",
            model: "mock",
            promptVersion: "test",
            calculatedAt: "2026-07-24T00:00:00.000Z",
        },
    ];

    const result = rankSearchSnapshot({
        profile: current,
        searchSnapshot: fixture([
            candidate("cheap-incomplete", { price: 300000 }),
            candidate("pricey-complete", { price: 590000, fuel: "diesel" }),
        ]),
    });
    const ranked = result.ranking.candidateScores
        .filter((score) => score.rank !== null)
        .sort((left, right) => left.rank - right.rank);

    assert.equal(ranked[0].vehicleId, "cheap-incomplete");
});

test("ranks candidates with deterministic weighted scores", () => {
    const result = rankSearchSnapshot({
        profile: profile(),
        searchSnapshot: fixture([
            candidate("near", { price: 500000, mileageKm: 60000 }),
            candidate("far", { price: 350000, mileageKm: 10000 }),
        ]),
        rankedAt: "2026-07-24T01:00:00.000Z",
    });

    assert.equal(result.ranking.candidateScores[0].vehicleId, "near");
    assert.equal(result.ranking.candidateScores[0].rank, 1);
    assert.equal(result.ranking.scoringRuleVersion, "wp1a-ranking-3");
});

test("prioritizes Wishlist soft matches before cheaper unrelated cars", () => {
    const current = createDefaultRecommendationProfile();
    current.activeCycle.cycleId = "cycle-1";
    current.budgetMax = 619000;
    current.preferredBrands = ["toyota"];
    current.preferredBodyTypes = ["mpv-suv"];
    current.yearMin = 2018;
    current.yearMax = 2022;
    current.transmission = "auto";
    current.activeCycle.wishlistSoftPreferenceFields = [
        "preferredBrands",
        "preferredBodyTypes",
        "yearMin",
        "yearMax",
        "transmission",
    ];

    const result = rankSearchSnapshot({
        profile: current,
        searchSnapshot: fixture([
            candidate("wishlist-like", {
                price: 579000,
                brand: "Toyota",
                bodyType: "mpv-suv",
                year: 2020,
                transmission: "automatic",
            }),
            candidate("cheap-unrelated", {
                price: 40000,
                brand: "Bentley",
                bodyType: "sedan",
                year: 2022,
                transmission: "automatic",
            }),
        ]),
        rankedAt: "2026-07-28T01:00:00.000Z",
    });

    assert.equal(
        result.ranking.candidateScores[0].vehicleId,
        "wishlist-like"
    );
});

test("treats a maximum budget as a ceiling and rewards the lower price", () => {
    const current = createDefaultRecommendationProfile();
    current.activeCycle.cycleId = "cycle-1";
    current.activeCycle.budget.maximum = 600000;
    current.budgetMax = 600000;
    current.activeCycle.preferences = [
        {
            factor: "price",
            weight: 0.5,
            status: "explicit",
            evidenceMessageIds: ["m1"],
            reason: "ราคาสำคัญ",
            model: "mock",
            promptVersion: "test",
            calculatedAt: "2026-07-24T00:00:00.000Z",
        },
        {
            factor: "mileage",
            weight: 0.5,
            status: "explicit",
            evidenceMessageIds: ["m1"],
            reason: "เลขไมล์สำคัญ",
            model: "mock",
            promptVersion: "test",
            calculatedAt: "2026-07-24T00:00:00.000Z",
        },
    ];

    const result = rankSearchSnapshot({
        profile: current,
        searchSnapshot: fixture([
            candidate("city", { price: 549000, mileageKm: 47088 }),
            candidate("city-v", { price: 490000, mileageKm: 22000 }),
        ]),
        rankedAt: "2026-07-24T01:00:00.000Z",
    });

    assert.equal(result.ranking.candidateScores[0].vehicleId, "city-v");
    const cityVPrice = result.ranking.candidateScores[0].factorScores.find(
        (item) => item.factor === "price"
    );
    const cityPrice = result.ranking.candidateScores[1].factorScores.find(
        (item) => item.factor === "price"
    );
    assert.equal(cityVPrice.normalizedScore, 1);
    assert.equal(cityPrice.normalizedScore, 0);
    assert.equal(
        cityVPrice.reason,
        "เปรียบเทียบราคาที่ต่ำกว่าภายในเพดานงบ"
    );
});

test("keeps target-price proximity when the user gives a real target", () => {
    const result = rankSearchSnapshot({
        profile: profile(),
        searchSnapshot: fixture([
            candidate("target", { price: 500000, mileageKm: 50000 }),
            candidate("cheaper", { price: 400000, mileageKm: 50000 }),
        ]),
        rankedAt: "2026-07-24T01:00:00.000Z",
    });

    assert.equal(result.ranking.candidateScores[0].vehicleId, "target");
    assert.equal(
        result.ranking.candidateScores[0].factorScores.find(
            (item) => item.factor === "price"
        ).reason,
        "วัดความใกล้เคียงกับราคาเป้าหมาย"
    );
});

test("missing data is excluded and remaining weights are renormalized", () => {
    const result = rankSearchSnapshot({
        profile: profile(),
        searchSnapshot: fixture([
            candidate("complete", { price: 500000, mileageKm: 50000 }),
            candidate("missing", { price: 500000, mileageKm: null }),
        ]),
        rankedAt: "2026-07-24T01:00:00.000Z",
    });
    const missing = result.ranking.candidateScores.find(
        (item) => item.vehicleId === "missing"
    );

    assert.notEqual(missing.totalScore, 0);
    assert.deepEqual(missing.missingFactors, ["mileage"]);
    assert.equal(
        missing.factorScores.find((item) => item.factor === "price").appliedWeight,
        1
    );
});

test("keeps filter needs-verification status visible after scoring", () => {
    const result = rankSearchSnapshot({
        profile: profile(),
        searchSnapshot: fixture([
            candidate("verify", {}, "needs_verification"),
        ]),
        rankedAt: "2026-07-24T01:00:00.000Z",
    });

    assert.equal(
        result.ranking.candidateScores[0].rankingStatus,
        "needs_verification"
    );
});

test("uses car id as the final deterministic tie break", () => {
    const result = rankSearchSnapshot({
        profile: profile(),
        searchSnapshot: fixture([candidate("b"), candidate("a")]),
        rankedAt: "2026-07-24T01:00:00.000Z",
    });

    assert.deepEqual(
        result.ranking.candidateScores.map((item) => item.vehicleId),
        ["a", "b"]
    );
});

test("reranks the same search snapshot and preserves previous ranks", () => {
    const current = profile();
    const first = rankSearchSnapshot({
        profile: current,
        searchSnapshot: fixture([
            candidate("near", { price: 500000, mileageKm: 60000 }),
            candidate("low-mileage", { price: 350000, mileageKm: 10000 }),
        ]),
        rankedAt: "2026-07-24T01:00:00.000Z",
    });
    current.activeCycle.searchSnapshots = [first.searchSnapshot];
    current.activeCycle.preferences = current.activeCycle.preferences.map(
        (item) => ({
            ...item,
            weight: item.factor === "price" ? 0.1 : 0.9,
        })
    );
    const reranked = rerankLatestSearchSnapshot({
        profile: current,
        rankedAt: "2026-07-24T02:00:00.000Z",
    });

    assert.equal(reranked.profile.activeCycle.searchSnapshots.length, 1);
    assert.equal(reranked.ranking.rankingRevision, 2);
    assert.equal(reranked.ranking.candidateScores[0].vehicleId, "low-mileage");
    assert.notEqual(reranked.ranking.candidateScores[0].previousRank, null);
});

test("reranking does not perform a new car search or add a search snapshot", () => {
    const current = profile();
    const first = rankSearchSnapshot({
        profile: current,
        searchSnapshot: fixture([candidate("car-1"), candidate("car-2")]),
        rankedAt: "2026-07-24T01:00:00.000Z",
    });
    current.activeCycle.searchSnapshots = [first.searchSnapshot];

    const reranked = rerankLatestSearchSnapshot({
        profile: current,
        rankedAt: "2026-07-24T02:00:00.000Z",
    });

    assert.equal(reranked.profile.activeCycle.searchSnapshots.length, 1);
    assert.equal(
        reranked.profile.activeCycle.searchSnapshots[0].searchId,
        "search-1"
    );
    assert.equal(
        reranked.profile.activeCycle.searchSnapshots[0].rankings.length,
        2
    );
});
