import assert from "node:assert/strict";
import test from "node:test";

import {
    buildRecommendationPresentation,
    buildRerankingAssistantMessage,
    buildSearchAssistantMessage,
} from "./recommendation-presentation.ts";

function snapshot() {
    return {
        searchId: "search-1",
        cycleId: "cycle-1",
        searchedAt: "2026-07-26T00:00:00.000Z",
        filteringRuleVersion: "filter-1",
        requestBody: {
            profile: {
                preferredBodyTypes: ["sedan"],
            },
        },
        rawCandidateCount: 2,
        candidates: [
            {
                vehicleId: "car-2",
                status: "needs_verification",
                facts: {
                    carId: "car-2",
                    title: "Toyota Altis",
                    price: 450000,
                    year: 2020,
                    mileageKm: null,
                    bodyType: "sedan",
                    brand: "Toyota",
                    model: "Altis",
                    fuel: null,
                    transmission: "automatic",
                    features: [],
                    highlights: [],
                },
                decisions: [
                    {
                        factor: "mileage",
                        status: "unknown",
                        expectedValue: 80000,
                        actualValue: null,
                        reason: "missing",
                    },
                ],
            },
            {
                vehicleId: "car-1",
                status: "eligible",
                facts: {
                    carId: "car-1",
                    title: "Honda Civic",
                    price: 500000,
                    year: 2021,
                    mileageKm: 50000,
                    bodyType: "sedan",
                    brand: "Honda",
                    model: "Civic",
                    fuel: null,
                    transmission: "automatic",
                    features: [],
                    highlights: [],
                },
                decisions: [],
            },
        ],
        rankings: [
            {
                rankingRevision: 1,
                rankedAt: "2026-07-26T00:00:00.000Z",
                scoringRuleVersion: "rank-1",
                weightSnapshot: {
                    mode: "personalized",
                    weights: [],
                    unsupportedFactors: [],
                    fallbackReason: null,
                    modelMetadata: {
                        provider: "mock",
                        model: "mock",
                        promptVersion: "mock",
                    },
                },
                candidateScores: [
                    {
                        vehicleId: "car-1",
                        rank: 1,
                        previousRank: null,
                        totalScore: 0.9,
                        rankingStatus: "ranked",
                        factorScores: [
                            {
                                factor: "price",
                                status: "scored",
                                actualValue: 500000,
                                normalizedScore: 1,
                                appliedWeight: 1,
                                reason: "test",
                            },
                        ],
                        missingFactors: [],
                    },
                    {
                        vehicleId: "car-2",
                        rank: 2,
                        previousRank: null,
                        totalScore: 0.5,
                        rankingStatus: "needs_verification",
                        factorScores: [
                            {
                                factor: "mileage",
                                status: "missing",
                                actualValue: null,
                                normalizedScore: null,
                                appliedWeight: null,
                                reason: "test",
                            },
                        ],
                        missingFactors: ["mileage"],
                    },
                ],
            },
        ],
    };
}

test("search-now acknowledgement is deterministic and asks no follow-up question", () => {
    const presentation = buildRecommendationPresentation(snapshot());
    const message = buildSearchAssistantMessage(presentation);

    assert.match(message, /ค้นหาและจัดอันดับ/);
    assert.match(message, /ด้านล่าง/);
    assert.equal((message.match(/\?/g) ?? []).length, 0);
    assert.doesNotMatch(message, /ทนทาน|ประหยัดน้ำมัน|100,000/);
});

test("empty search acknowledgement reports no displayed cars without a question", () => {
    const message = buildSearchAssistantMessage({
        searchId: "search-empty",
        rankingRevision: null,
        ruleVersion: "test",
        status: "empty",
        items: [],
    });

    assert.match(message, /ยังไม่พบรถ/);
    assert.equal((message.match(/\?/g) ?? []).length, 0);
});

test("empty year-constrained search asks for the user's preferred new range", () => {
    const message = buildSearchAssistantMessage(
        {
            searchId: "search-empty-year",
            rankingRevision: null,
            ruleVersion: "test",
            status: "empty",
            items: [],
        },
        { yearMin: 2017, yearMax: 2019 }
    );

    assert.match(message, /ช่วงปีไหนเป็นพิเศษ/);
    assert.equal((message.match(/\?/g) ?? []).length, 1);
    assert.doesNotMatch(message, /2015|2021/);
});

test("orders presentation by backend rank and explains only scored facts", () => {
    const result = buildRecommendationPresentation(snapshot());

    assert.equal(result.items[0].vehicleId, "car-1");
    assert.equal(
        result.items[0].customerReason,
        "ตรงกับสิ่งที่คุณมองหา: รถเก๋ง"
    );
    assert.match(result.items[0].reason, /ไม่มีความแตกต่างที่ชัดเจน/);
    assert.match(result.items[0].comparison, /อันดับ 1/);
});

test("keeps missing facts visible as cautions and needs verification", () => {
    const result = buildRecommendationPresentation(snapshot());
    const item = result.items.find((candidate) => candidate.vehicleId === "car-2");

    assert.equal(item.status, "needs_verification");
    assert.equal(item.dataStatus, "needs_verification");
    assert.deepEqual(item.verificationItems, [
        "ยังไม่มีข้อมูลเลขไมล์ในระบบ",
    ]);
    assert.equal(item.cautions.length, 1);
    assert.equal(result.items[0].dataStatus, "sufficient");
});

test("uses partial when ranking can continue with one missing factor", () => {
    const input = snapshot();
    input.candidates[0].status = "eligible";
    input.candidates[0].decisions = [];
    const result = buildRecommendationPresentation(input);
    const item = result.items.find((candidate) => candidate.vehicleId === "car-2");

    assert.equal(item.dataStatus, "partial");
    assert.deepEqual(item.verificationItems, [
        "ยังไม่มีข้อมูลเลขไมล์ในระบบ",
    ]);
});

test("never exposes location or dealer identifiers in presentation facts", () => {
    const result = buildRecommendationPresentation(snapshot());

    assert.equal("location" in result.items[0].facts, false);
    assert.equal("dealerId" in result.items[0].facts, false);
    assert.equal(result.items[0].image.status, "unavailable");
});

test("returns a deterministic fallback when ranking is unavailable", () => {
    const input = snapshot();
    input.rankings = [];
    const result = buildRecommendationPresentation(input);

    assert.equal(result.status, "ranking_fallback");
    assert.equal(result.items[0].rank, null);
    assert.equal(result.items[0].dataStatus, "needs_verification");
    assert.match(result.items[0].reason, /ต้องตรวจสอบเพิ่มเติม/);
});

test("explains City V, City, and Civic from weighted price and mileage facts", () => {
    const input = {
        searchId: "search-honda",
        cycleId: "cycle-honda",
        searchedAt: "2026-07-27T00:00:00.000Z",
        filteringRuleVersion: "filter-1",
        requestBody: {},
        rawCandidateCount: 3,
        candidates: [
            {
                vehicleId: "city",
                status: "eligible",
                facts: {
                    carId: "city",
                    title: "HONDA CITY",
                    price: 549000,
                    year: 2023,
                    mileageKm: 47088,
                    bodyType: "sedan",
                    brand: "HONDA",
                    model: "CITY",
                    fuel: null,
                    transmission: "automatic",
                    features: [],
                    highlights: [],
                },
                decisions: [],
            },
            {
                vehicleId: "city-v",
                status: "eligible",
                facts: {
                    carId: "city-v",
                    title: "HONDA CITY V",
                    price: 490000,
                    year: 2023,
                    mileageKm: 22000,
                    bodyType: "sedan",
                    brand: "HONDA",
                    model: "CITY",
                    fuel: null,
                    transmission: "automatic",
                    features: [],
                    highlights: [],
                },
                decisions: [],
            },
            {
                vehicleId: "civic",
                status: "eligible",
                facts: {
                    carId: "civic",
                    title: "HONDA CIVIC E",
                    price: 599000,
                    year: 2020,
                    mileageKm: 57000,
                    bodyType: "sedan",
                    brand: "HONDA",
                    model: "CIVIC",
                    fuel: null,
                    transmission: "automatic",
                    features: [],
                    highlights: [],
                },
                decisions: [],
            },
        ],
        rankings: [
            {
                rankingRevision: 1,
                rankedAt: "2026-07-27T00:00:00.000Z",
                scoringRuleVersion: "wp1a-ranking-2",
                weightSnapshot: {
                    mode: "equal_weight",
                    weights: [
                        {
                            factor: "price",
                            weight: 0.5,
                            status: "explicit",
                            evidenceMessageIds: ["m1"],
                            reason: "ราคาสำคัญ",
                        },
                        {
                            factor: "mileage",
                            weight: 0.5,
                            status: "explicit",
                            evidenceMessageIds: ["m1"],
                            reason: "เลขไมล์สำคัญ",
                        },
                    ],
                    unsupportedFactors: [],
                    fallbackReason: null,
                    modelMetadata: {
                        provider: "test",
                        model: "test",
                        promptVersion: "test",
                    },
                },
                candidateScores: [
                    {
                        vehicleId: "city-v",
                        rank: 1,
                        previousRank: null,
                        totalScore: 1,
                        rankingStatus: "ranked",
                        factorScores: [
                            {
                                factor: "price",
                                status: "scored",
                                actualValue: 490000,
                                normalizedScore: 1,
                                appliedWeight: 0.5,
                                reason: "เปรียบเทียบราคาที่ต่ำกว่าภายในเพดานงบ",
                            },
                            {
                                factor: "mileage",
                                status: "scored",
                                actualValue: 22000,
                                normalizedScore: 1,
                                appliedWeight: 0.5,
                                reason: "เปรียบเทียบเลขไมล์ภายใน candidate set เดียวกัน",
                            },
                        ],
                        missingFactors: [],
                    },
                    {
                        vehicleId: "city",
                        rank: 2,
                        previousRank: null,
                        totalScore: 0.6,
                        rankingStatus: "ranked",
                        factorScores: [
                            {
                                factor: "price",
                                status: "scored",
                                actualValue: 549000,
                                normalizedScore: 0.5,
                                appliedWeight: 0.5,
                                reason: "เปรียบเทียบราคาที่ต่ำกว่าภายในเพดานงบ",
                            },
                            {
                                factor: "mileage",
                                status: "scored",
                                actualValue: 47088,
                                normalizedScore: 0.7,
                                appliedWeight: 0.5,
                                reason: "เปรียบเทียบเลขไมล์ภายใน candidate set เดียวกัน",
                            },
                        ],
                        missingFactors: [],
                    },
                    {
                        vehicleId: "civic",
                        rank: 3,
                        previousRank: null,
                        totalScore: 0.2,
                        rankingStatus: "ranked",
                        factorScores: [
                            {
                                factor: "price",
                                status: "scored",
                                actualValue: 599000,
                                normalizedScore: 0,
                                appliedWeight: 0.5,
                                reason: "เปรียบเทียบราคาที่ต่ำกว่าภายในเพดานงบ",
                            },
                            {
                                factor: "mileage",
                                status: "scored",
                                actualValue: 57000,
                                normalizedScore: 0.4,
                                appliedWeight: 0.5,
                                reason: "เปรียบเทียบเลขไมล์ภายใน candidate set เดียวกัน",
                            },
                        ],
                        missingFactors: [],
                    },
                ],
            },
        ],
    };

    const result = buildRecommendationPresentation(input);
    assert.equal(result.items[0].vehicleId, "city-v");
    // ตัวเลขในข้อความเปรียบเทียบเป็น "ส่วนต่างจากคันอ้างอิง" ไม่ใช่ราคาของคันนั้น
    // จึงต้องระบุคันอ้างอิงมาในประโยคเสมอ (คันอันดับ 1 เทียบกับอันดับ 2, คันอื่นเทียบกับอันดับ 1)
    assert.equal(
        result.items[0].customerReason,
        "จุดเด่นของคันนี้: ราคาต่ำกว่าอันดับ 2 อยู่ 59,000 บาท"
    );
    assert.deepEqual(result.items[0].strengths, [
        "ราคาต่ำกว่าอันดับ 2 อยู่ 59,000 บาท",
        "เลขไมล์ต่ำกว่าอันดับ 2 อยู่ 25,088 กม.",
    ]);
    assert.ok(
        result.items[1].tradeoffs.includes("ราคาสูงกว่าอันดับ 1 อยู่ 59,000 บาท")
    );
    assert.ok(
        result.items[2].tradeoffs.includes(
            "ราคาสูงกว่าอันดับ 1 อยู่ 109,000 บาท"
        )
    );
    // regression: ห้ามมีข้อความเปรียบเทียบใดระบุจำนวนเงิน/เลขไมล์/ปี โดยไม่บอกว่าเทียบกับคันไหน
    // (เคสจริง: "ราคาต่ำกว่า 220,000 บาท" ถูกอ่านเป็นราคาของรถคันนั้นทั้งโดยลูกค้าและโดยโมเดล)
    for (const item of result.items) {
        for (const point of [...item.strengths, ...item.tradeoffs]) {
            if (!/\d/.test(point)) continue;
            assert.ok(
                point.includes("อันดับ") || point.includes("คันที่นำมาเทียบ"),
                `comparison point ไม่ได้ระบุคันอ้างอิง: "${point}"`
            );
        }
    }
    assert.ok(
        result.items.every(
            (item) =>
                [...item.strengths, ...item.tradeoffs].length <= 2 &&
                ![...item.strengths, ...item.tradeoffs].some(
                    (point) =>
                        point.includes("ปีรถ") || point.includes("ยี่ห้อ")
                )
        )
    );

    const message = buildRerankingAssistantMessage(result);
    assert.match(message, /อันดับ 1 คือ HONDA CITY V/);
    assert.match(message, /ราคา 490,000 บาท/);
    assert.match(message, /เลขไมล์ 22,000 กม./);
    assert.match(message, /ราคาต่ำกว่าอันดับ 2 อยู่ 59,000 บาท/);
    assert.doesNotMatch(message, /เมื่อเทียบกับอันดับ 2 คันนี้ราคาต่ำกว่าอันดับ/);
    assert.doesNotMatch(message, /คุณภาพดี|ใช้งานได้ยาว|ทั้งหมดมีเลขไมล์ต่ำ/);
});
