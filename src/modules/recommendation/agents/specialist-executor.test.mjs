import assert from "node:assert/strict";
import test from "node:test";

import { findAdvisorSearchSnapshot } from "./advisor-snapshot.ts";
import {
    validateSpecialistAnalysis,
} from "./specialist-contract.ts";
import { executeSpecialists } from "./specialist-executor.ts";
import { createDefaultRecommendationProfile } from "../profile-types.ts";

const car = {
    carId: "car-1",
    title: "Toyota Veloz",
    price: 619000,
    year: 2022,
    mileageKm: 37000,
    bodyType: "SUV/MPV",
    brand: "Toyota",
    model: "Veloz",
    fuel: null,
    transmission: "auto",
    features: [],
    highlights: [],
};

function validOutput(vehicleId = "car-1") {
    return JSON.stringify({
        overview:
            "จากข้อมูลที่มี รถคันนี้มีปีและเลขไมล์ให้ใช้เปรียบเทียบ แต่ยังต้องตรวจสภาพจริงก่อนตัดสินใจ",
        vehicleFindings: [
            {
                vehicleId,
                observation:
                    "รถปี 2022 และมีเลขไมล์ 37,000 กิโลเมตรตามข้อมูลในระบบ",
                evidenceFields: ["year", "mileageKm"],
                kind: "fact",
                tradeoff: "รถใหม่กว่าอาจมีราคาสูงกว่า",
                nextStep: "ทดลองขับและตรวจสภาพด้วยรายการเดียวกัน",
            },
        ],
        missingData: ["ยังไม่มีผลการตรวจสภาพรถจริง"],
        followUpSuggestion: "ต้องการดูรายการจุดที่ควรให้ช่างตรวจเพิ่มเติมหรือไม่",
    });
}

test("finds only the persisted search snapshot requested by searchId", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-1";
    profile.activeCycle.searchSnapshots = [
        {
            searchId: "search-1",
            cycleId: "cycle-1",
            searchedAt: "2026-07-28T00:00:00.000Z",
            filteringRuleVersion: "test",
            requestBody: {},
            rawCandidateCount: 1,
            candidates: [],
            rankings: [],
        },
    ];
    assert.equal(
        findAdvisorSearchSnapshot({ profile, searchId: "search-1" })
            ?.searchId,
        "search-1"
    );
    assert.equal(
        findAdvisorSearchSnapshot({ profile, searchId: "search-other" }),
        null
    );
});

test("rejects invented vehicles and unsupported certainty", () => {
    assert.equal(
        validateSpecialistAnalysis({
            content: validOutput("invented-car"),
            candidates: [car],
        }),
        null
    );
    const guaranteed = JSON.parse(validOutput());
    guaranteed.overview = "ยืนยันได้ว่ารถคันนี้ไม่มีชน";
    assert.equal(
        validateSpecialistAnalysis({
            content: JSON.stringify(guaranteed),
            candidates: [car],
        }),
        null
    );
});

test("renders factual values from the persisted candidate instead of model prose", () => {
    const incorrect = JSON.parse(validOutput());
    incorrect.vehicleFindings[0].observation =
        "รถปี 2020 และมีเลขไมล์ 99,999 กิโลเมตร";
    const validated = validateSpecialistAnalysis({
        content: JSON.stringify(incorrect),
        candidates: [car],
    });
    assert.equal(
        validated?.vehicleFindings[0].observation,
        "ปีรถ 2022 · เลขไมล์ 37,000 กม."
    );
});

test("sanitizes specialist prose to the canonical vehicle title and Thai user terms", () => {
    const candidate = {
        ...car,
        carId: "mg-5",
        title: "MG MG5 X SUNROOF",
        brand: "MG",
        model: "MG5",
        mileageKm: null,
    };
    const output = JSON.stringify({
        overview: "รถคันนี้อยู่ใน D-segment",
        vehicleFindings: [
            {
                vehicleId: "mg-5",
                observation:
                    "MG5 เป็นรถ sedan และมี knownLimitations เรื่อง mileage missing",
                evidenceFields: ["year"],
                kind: "analysis",
                tradeoff: "service history ยังไม่ชัดเจน",
                nextStep: "ตรวจสอบ D-segment และ missing เพิ่มเติม",
            },
        ],
        missingData: ["mileageKm missing"],
        followUpSuggestion: "ตรวจสอบข้อมูลก่อนตัดสินใจ",
    });

    const validated = validateSpecialistAnalysis({
        content: output,
        candidates: [candidate],
    });
    const finding = validated?.vehicleFindings[0];

    assert.equal(validated?.overview, "รถคันนี้อยู่ใน รถขนาดใหญ่");
    assert.equal(
        finding?.observation,
        "รถคันนี้ เป็นรถเก๋ง และมี ข้อจำกัดของข้อมูล เรื่อง ยังไม่มีข้อมูลเลขไมล์"
    );
    assert.equal(finding?.tradeoff, "ประวัติการบำรุงรักษา ยังไม่ชัดเจน");
    assert.equal(
        finding?.nextStep,
        "ตรวจสอบ รถขนาดใหญ่ และ ยังไม่มีข้อมูล เพิ่มเติม"
    );
    assert.deepEqual(validated?.missingData, ["เลขไมล์ ยังไม่มีข้อมูล"]);
    assert.doesNotMatch(
        [finding?.observation, finding?.tradeoff, finding?.nextStep].join("\n"),
        /sedan|D-segment|knownLimitations|service history|mileageKm|missing/i
    );
});

test("turns a fact with no snapshot value into data requiring verification", () => {
    const missing = JSON.parse(validOutput());
    missing.vehicleFindings[0] = {
        vehicleId: "car-1",
        observation: "รถคันนี้ใช้น้ำมันเบนซิน",
        evidenceFields: ["fuel"],
        kind: "fact",
    };
    const validated = validateSpecialistAnalysis({
        content: JSON.stringify(missing),
        candidates: [car],
    });
    assert.deepEqual(validated?.vehicleFindings[0], {
        vehicleId: "car-1",
        observation: "เชื้อเพลิง ยังไม่มีข้อมูลในระบบ",
        evidenceFields: [],
        kind: "needs_verification",
        tradeoff: null,
        nextStep: "ตรวจสอบข้อมูลของรถคันนี้เพิ่มเติมก่อนตัดสินใจ",
    });
});

test("ข้อมูลที่ควรตรวจเพิ่ม ต้องเหลือเฉพาะช่องข้อมูลที่ระบบมีได้แต่ยังว่าง", () => {
    const output = JSON.parse(validOutput());
    output.missingData = [
        "เชื้อเพลิง ยังไม่มีข้อมูลในระบบ", // ช่องจริงและว่างจริง (car.fuel = null) → เก็บไว้
        "ประวัติอุบัติเหตุ", // Car API ไม่เคยส่งมา → ต้องถูกตัด
        "ภาระไฟแนนซ์", // ไม่มีในสัญญา API → ต้องถูกตัด
        "ประวัติการซ่อมบำรุง", // ไม่มีในสัญญา API → ต้องถูกตัด
        "ยังไม่มีผลการตรวจสภาพรถจริง", // ไม่ใช่ช่องข้อมูล → ต้องถูกตัด
        "ราคา ยังไม่มีข้อมูล", // เป็นช่องจริงแต่มีค่าอยู่แล้ว → ต้องถูกตัด
    ];

    const validated = validateSpecialistAnalysis({
        content: JSON.stringify(output),
        candidates: [car],
    });

    assert.deepEqual(validated?.missingData, ["เชื้อเพลิง ยังไม่มีข้อมูลในระบบ"]);
});

test("ถ้าข้อมูลครบทุกช่อง ต้องไม่เหลือรายการที่ควรตรวจเพิ่มเลย", () => {
    const complete = {
        ...car,
        fuel: "เบนซิน",
        features: ["กล้องหลัง"],
        highlights: ["มือเดียว"],
    };
    const output = JSON.parse(validOutput());
    output.missingData = ["ประวัติอุบัติเหตุ", "เชื้อเพลิง ยังไม่มีข้อมูล"];

    const validated = validateSpecialistAnalysis({
        content: JSON.stringify(output),
        candidates: [complete],
    });

    assert.deepEqual(validated?.missingData, []);
});

test("one specialist failure does not discard successful results", async () => {
    const results = await executeSpecialists({
        specialists: ["mechanic", "valuation"],
        context: {
            searchId: "search-1",
            cycleId: "cycle-1",
            profileSummary: "ต้องการรถครอบครัว",
            candidates: [car],
        },
        question: "ช่วยวิเคราะห์รถชุดนี้",
        dependencies: {
            createModel(specialist) {
                return {
                    async invoke() {
                        if (specialist === "valuation") {
                            throw new Error("provider details must stay hidden");
                        }
                        return { content: validOutput() };
                    },
                };
            },
        },
    });
    assert.equal(results.length, 2);
    assert.equal(results[0].status, "completed");
    assert.equal(results[1].status, "failed");
    assert.doesNotMatch(
        results[1].publicMessage ?? "",
        /provider details/
    );
});

test("retrying one role invokes only that selected specialist", async () => {
    const invoked = [];
    const results = await executeSpecialists({
        specialists: ["document_risk"],
        context: {
            searchId: "search-1",
            cycleId: "cycle-1",
            profileSummary: "ต้องการรถครอบครัว",
            candidates: [car],
        },
        question: "ลองวิเคราะห์เอกสารอีกครั้ง",
        dependencies: {
            createModel(specialist) {
                invoked.push(specialist);
                return {
                    async invoke() {
                        return { content: validOutput() };
                    },
                };
            },
        },
    });
    assert.deepEqual(invoked, ["document_risk"]);
    assert.equal(results[0].status, "completed");
});

test("normalizes harmless Qwen JSON variations without losing grounding", () => {
    const content = `<think>prepare a concise answer</think>\n\`\`\`json
    {
      "summary": "คันนี้เหมาะใช้เป็นจุดตั้งต้นในการเปรียบเทียบ",
      "findings": [{
        "carId": "car-1",
        "advice": "ปีและเลขไมล์ช่วยกำหนดลำดับการตรวจรถคันนี้",
        "evidenceFields": ["year", "mileageKm"],
        "kind": "recommendation",
        "tradeOff": "ยังไม่ได้ตรวจสภาพจริง",
        "action": "ทดลองขับและให้ช่างตรวจรถ"
      }],
      "missingData": null,
      "followUp": "ต้องการดูรายการตรวจเพิ่มเติมหรือไม่",
      "extraExplanation": "ignored safely"
    }
    \`\`\``;
    const validated = validateSpecialistAnalysis({
        content,
        candidates: [car],
    });
    assert.equal(validated?.vehicleFindings[0].vehicleId, "car-1");
    assert.equal(validated?.vehicleFindings[0].kind, "analysis");
    assert.equal(validated?.vehicleFindings[0].tradeoff, "ยังไม่ได้ตรวจสภาพจริง");
    assert.equal(validated?.vehicleFindings[0].nextStep, "ทดลองขับและให้ช่างตรวจรถ");
});

test("ไม่ปล่อยคำแนะนำที่ขาดรถ และใช้ fallback ให้ครบทุกคัน", async () => {
    const candidates = Array.from({ length: 5 }, (_, index) => ({
        ...car,
        carId: `car-${index + 1}`,
        title: `Toyota Test ${index + 1}`,
        year: 2020 + index,
    }));
    const incompleteOutput = JSON.stringify({
        overview: "มีคำแนะนำบางส่วน",
        vehicleFindings: [
            {
                vehicleId: "car-1",
                observation: "ควรตรวจรถจริง",
                evidenceFields: ["year"],
                kind: "analysis",
                tradeoff: null,
                nextStep: "ให้ช่างตรวจรถ",
            },
        ],
        missingData: [],
        followUpSuggestion: null,
    });

    const results = await executeSpecialists({
        specialists: ["mechanic"],
        context: {
            searchId: "search-1",
            cycleId: "cycle-1",
            profileSummary: "ต้องการรถใช้งานทั่วไป",
            candidates,
        },
        question: "ขอคำแนะนำด้าน mechanic",
        dependencies: {
            createModel() {
                return { async invoke() { return { content: incompleteOutput }; } };
            },
        },
    });

    assert.equal(results[0].status, "completed");
    assert.equal(results[0].errorCode, "incomplete_specialist_output_fallback");
    assert.deepEqual(
        results[0].analysis?.vehicleFindings.map((finding) => finding.vehicleId),
        ["car-1", "car-2", "car-3", "car-4", "car-5"]
    );
});
