import assert from "node:assert/strict";
import test from "node:test";

import {
    SPECIALIST_COMMON_RULES,
} from "../../lib/recommendation/specialist-analysis-prompt.ts";
import { SPECIALIST_PERSONAS } from "./agents/specialist-personas.ts";
import {
    executeSpecialists,
} from "./agents/specialist-executor.ts";
import {
    validateSpecialistAnalysis,
} from "./agents/specialist-contract.ts";

const candidates = [
    {
        carId: "car-1",
        title: "Toyota Corolla Altis A",
        price: 520000,
        year: 2022,
        mileageKm: 30000,
        bodyType: "sedan",
        brand: "Toyota",
        model: "Corolla Altis",
        fuel: "เบนซิน",
        transmission: "อัตโนมัติ",
        features: ["กล้องหลัง"],
        highlights: [],
    },
    {
        carId: "car-2",
        title: "Toyota Corolla Altis B",
        price: 490000,
        year: 2021,
        mileageKm: null,
        bodyType: "sedan",
        brand: "Toyota",
        model: "Corolla Altis",
        fuel: "เบนซิน",
        transmission: "อัตโนมัติ",
        features: [],
        highlights: [],
    },
    {
        carId: "car-3",
        title: "Honda Civic RS",
        price: 699000,
        year: 2023,
        mileageKm: 18000,
        bodyType: "sedan",
        brand: "Honda",
        model: "Civic",
        fuel: "เบนซิน",
        transmission: "อัตโนมัติ",
        features: [],
        highlights: [],
    },
    {
        carId: "car-4",
        title: "Mazda CX-30 SP",
        price: 799000,
        year: 2022,
        mileageKm: 25000,
        bodyType: "SUV",
        brand: "Mazda",
        model: "CX-30",
        fuel: null,
        transmission: "อัตโนมัติ",
        features: [],
        highlights: [],
    },
    {
        carId: "car-5",
        title: "ISUZU D-MAX 1.9",
        price: 579000,
        year: 2023,
        mileageKm: 12000,
        bodyType: "กระบะ",
        brand: "ISUZU",
        model: "D-MAX",
        fuel: "ดีเซล",
        transmission: "ธรรมดา",
        features: [],
        highlights: [],
    },
];

function invalidModel() {
    return {
        async invoke() {
            return { content: "คำตอบถูกตัดจบ" };
        },
    };
}

test("REG-03/05/11: fallback keeps every supplied vehicle and exact full title", async () => {
    const results = await executeSpecialists({
        specialists: ["usage", "mechanic", "valuation", "document_risk"],
        context: {
            searchId: "search-regression",
            cycleId: "cycle-regression",
            profileSummary: "ใช้รถเดินทางไปทำงาน",
            candidates,
        },
        question: "ช่วยเปรียบเทียบรถทั้ง 5 คัน",
        dependencies: { createModel: () => invalidModel() },
    });

    assert.equal(results.length, 4);
    for (const result of results) {
        assert.equal(result.status, "completed");
        assert.equal(result.analysis?.vehicleFindings.length, 5);
        assert.deepEqual(
            result.analysis?.vehicleFindings.map((finding) => finding.vehicleId),
            candidates.map((candidate) => candidate.carId)
        );
        for (const candidate of candidates) {
            const finding = result.analysis?.vehicleFindings.find(
                (item) => item.vehicleId === candidate.carId
            );
            assert.match(finding?.observation ?? "", new RegExp(candidate.title));
        }
    }
});

test("REG-04/07/08/09/12: grounded facts use Thai vehicle vocabulary and expose missing mileage honestly", () => {
    const content = JSON.stringify({
        overview: "ใช้ปีรถและเลขไมล์ที่มีเพื่อเปรียบเทียบเบื้องต้น",
        vehicleFindings: candidates.map((candidate) => ({
            vehicleId: candidate.carId,
            observation: "ข้อความจากโมเดลที่อาจมีตัวเลขผิด",
            evidenceFields: ["year", "mileageKm"],
            kind: "fact",
        })),
        missingData: ["เลขไมล์ ยังไม่มีข้อมูลในระบบ", "ประวัติอุบัติเหตุ"],
        followUpSuggestion: "ตรวจสอบรถจริงก่อนตัดสินใจ",
    });

    const validated = validateSpecialistAnalysis({ content, candidates });
    assert.ok(validated);
    assert.equal(validated.vehicleFindings.length, 5);
    assert.deepEqual(validated.missingData, ["เลขไมล์ ยังไม่มีข้อมูลในระบบ"]);

    for (const finding of validated.vehicleFindings) {
        assert.match(finding.observation, /ปีรถ/);
        assert.doesNotMatch(finding.observation, /mileageKm|missing|ไมล์$/i);
        assert.doesNotMatch(finding.observation, /knownLimitations|D-segment|service history/i);
    }

    const missingMileage = validated.vehicleFindings.find(
        (finding) => finding.vehicleId === "car-2"
    );
    assert.match(missingMileage?.observation ?? "", /เลขไมล์ ยังไม่มีข้อมูลในระบบ/);
});

test("REG-10: unsupported certainty is rejected before it can reach the user", () => {
    const content = JSON.stringify({
        overview: "ยืนยันได้ว่ารถทุกคันไม่มีชนและปลอดภัยแน่นอน",
        vehicleFindings: candidates.map((candidate) => ({
            vehicleId: candidate.carId,
            observation: "ควรเปรียบเทียบข้อมูลที่มี",
            evidenceFields: ["year"],
            kind: "analysis",
        })),
        missingData: [],
        followUpSuggestion: "ตรวจสอบรถจริงก่อนตัดสินใจ",
    });

    assert.equal(validateSpecialistAnalysis({ content, candidates }), null);
});

test("REG-13: valuation fallback stays focused on suitability instead of sales negotiation", async () => {
    const result = await executeSpecialists({
        specialists: ["valuation"],
        context: {
            searchId: "search-regression",
            cycleId: "cycle-regression",
            profileSummary: "ต้องการรถสำหรับเดินทางไปทำงาน",
            candidates,
        },
        question: "ช่วยดูความคุ้มค่า",
        dependencies: { createModel: () => invalidModel() },
    });
    const text = [
        result[0].analysis?.overview,
        ...(result[0].analysis?.vehicleFindings ?? []).flatMap((finding) => [
            finding.observation,
            finding.tradeoff,
            finding.nextStep,
        ]),
    ].filter(Boolean).join("\n");

    assert.match(text, /ความคุ้มค่า/);
    assert.doesNotMatch(text, /ต่อรอง|ส่วนลด|ราคาเป้าหมาย|ควรซื้อ/);
    assert.match(SPECIALIST_PERSONAS.valuation.scope, /ความคุ้มค่า/);
    assert.match(SPECIALIST_COMMON_RULES, /Do not tell the user which car they must choose/);
});
