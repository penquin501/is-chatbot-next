import assert from "node:assert/strict";
import test from "node:test";

import {
    adaptRecommendationProfile,
    createDefaultRecommendationProfile,
} from "../profile-types.ts";
import {
    generateAdvisorOverview,
    mergeSpecialistSynthesis,
    synthesizeAdvisorReport,
} from "./advisor-report-synthesizer.ts";
import { saveAdvisorReport } from "./advisor-report-store.ts";

const analysis = {
    overview: "คันนี้อยู่ในงบและเหมาะใช้เป็นจุดตั้งต้นในการเปรียบเทียบความคุ้มค่า",
    vehicleFindings: [
        {
            vehicleId: "car-1",
            observation: "ราคายังเหลืองบสำหรับการตรวจสภาพก่อนตัดสินใจ",
            evidenceFields: ["price"],
            kind: "analysis",
            tradeoff: "การประหยัดงบยังไม่ยืนยันสภาพรถจริง",
            nextStep: "ใช้รายการตรวจเดียวกันเปรียบเทียบกับคันอื่น",
        },
    ],
    missingData: ["ยังไม่มีผลตรวจสภาพจริง"],
    followUpSuggestion: null,
};

const car = {
    carId: "car-1",
    title: "Car 1",
    price: 500000,
    year: 2022,
    mileageKm: 20000,
    bodyType: "sedan",
    brand: "Toyota",
    model: "Test",
    fuel: null,
    transmission: "auto",
    features: [],
    highlights: [],
};

function report(specialist, overrides = {}) {
    return {
        specialist,
        status: "completed",
        analysis,
        latencyMs: 10,
        promptVersion: "test",
        errorCode: null,
        publicMessage: null,
        completedAt: "2026-07-28T00:00:00.000Z",
        ...overrides,
    };
}

function synthesisOutput(overrides = {}) {
    return JSON.stringify({
        introduction: "มุมมองเพื่อช่วยพิจารณา",
        sections: [
            {
                specialist: "valuation",
                title: "มุมมองด้านราคา",
                summary: "ส่วนต่างราคาควรพิจารณาควบคู่กับปีและเลขไมล์",
                content: "พิจารณาราคาจากข้อมูลที่มี",
            },
            {
                specialist: "mechanic",
                title: "มุมมองด้านสภาพรถ",
                summary: "ควรตรวจรถจริงด้วยเกณฑ์เดียวกัน",
                content: "ยังต้องตรวจสภาพจริง",
            },
        ],
        disagreements: [
            "ด้านราคามองจากตัวเลขที่มี ขณะที่ด้านสภาพยังต้องตรวจรถจริง",
        ],
        missingData: ["ยังไม่มีผลตรวจสภาพจริง"],
        conclusion: "ผู้ใช้สามารถพิจารณาตามปัจจัยที่ให้ความสำคัญ",
        ...overrides,
    });
}

test("ผู้เชี่ยวชาญต้องได้รถอันดับต้น 5 คัน ไม่ใช่ทั้งกอง", async () => {
    const {
        ADVISOR_CANDIDATE_LIMIT,
        addAdvisorVehicleLabels,
        selectAdvisorCandidates,
    } = await import(
        "./advisor-report-service.ts"
    );

    assert.equal(ADVISOR_CANDIDATE_LIMIT, 5);

    // สลับลำดับมาให้ เพื่อยืนยันว่าเลือกตามอันดับจริง ไม่ใช่ตามลำดับใน array
    const items = [
        { rank: 7, vehicleId: "g" },
        { rank: 2, vehicleId: "b" },
        { rank: null, vehicleId: "unranked" },
        { rank: 1, vehicleId: "a" },
        { rank: 5, vehicleId: "e" },
        { rank: 3, vehicleId: "c" },
        { rank: 4, vehicleId: "d" },
    ];

    assert.deepEqual(
        selectAdvisorCandidates(items).map((item) => item.vehicleId),
        ["a", "b", "c", "d", "e"]
    );

    // รถที่จัดอันดับไม่ได้ ต้องไม่ถูกส่งไป แม้รถที่จัดอันดับแล้วมีไม่ถึง 5 คัน
    const thin = [
        { rank: null, vehicleId: "unranked-1" },
        { rank: 2, vehicleId: "b" },
        { rank: null, vehicleId: "unranked-2" },
        { rank: 1, vehicleId: "a" },
    ];
    assert.deepEqual(
        selectAdvisorCandidates(thin).map((item) => item.vehicleId),
        ["a", "b"]
    );

    // ไม่มีคันไหนจัดอันดับได้เลย → ต้องไม่ส่งอะไรไป (ปลายทางจะโยน error ว่าไม่มีรถให้วิเคราะห์)
    assert.deepEqual(
        selectAdvisorCandidates([{ rank: null, vehicleId: "x" }]),
        []
    );

    const labelled = addAdvisorVehicleLabels(
        [report("document_risk")],
        [{
            carId: "car-1",
            brand: "Toyota",
            model: "Yaris Ativ",
            advisorRank: 2,
        }]
    );
    assert.equal(
        labelled[0].analysis.vehicleFindings[0].vehicleLabel,
        "Toyota Yaris Ativ"
    );
    assert.equal(
        labelled[0].analysis.vehicleFindings[0].advisorRank,
        2
    );
});

test("legacy profiles gain an empty advisor report history", () => {
    const profile = adaptRecommendationProfile({
        budgetMax: 600000,
    });
    assert.deepEqual(profile.advisorReports, []);
});

test("persisted advisor reports survive profile adaptation", () => {
    const profile = createDefaultRecommendationProfile();
    profile.advisorReports.push({
        reportId: "report-1",
        searchId: "search-1",
        cycleId: "cycle-1",
        mode: "single",
        question: null,
        candidateVehicleIds: ["car-1"],
        results: [],
        synthesis: {
            introduction: "บทนำ",
            sections: [],
            disagreements: [],
            missingData: [],
            conclusion: "สรุป",
            usedFallback: false,
        },
        status: "completed",
        createdAt: "2026-07-28T00:00:00.000Z",
        updatedAt: "2026-07-28T00:00:00.000Z",
    });
    assert.equal(
        adaptRecommendationProfile(profile).advisorReports[0]?.reportId,
        "report-1"
    );
    assert.equal(
        adaptRecommendationProfile(profile).advisorReports[0]?.metrics
            .specialistCalls,
        0
    );
});

test("synthesis failure keeps successful specialist evidence in a safe fallback", async () => {
    const synthesis = await synthesizeAdvisorReport({
        candidates: [car],
        results: [report("valuation")],
        question: null,
        createModel() {
            return {
                async invoke() {
                    return { content: "not-json" };
                },
            };
        },
    });
    assert.equal(synthesis.usedFallback, true);
    assert.equal(synthesis.sections[0]?.specialist, "valuation");
    assert.deepEqual(synthesis.missingData, [
        "ยังไม่มีผลตรวจสภาพจริง",
    ]);
});

test("incomplete synthesis falls back without losing a successful specialist", async () => {
    const synthesis = await synthesizeAdvisorReport({
        candidates: [car],
        results: [report("valuation"), report("mechanic")],
        question: null,
        createModel() {
            return {
                async invoke() {
                    return {
                        content: synthesisOutput({
                            sections: [
                                {
                                    specialist: "valuation",
                                    title: "ราคา",
                                    content: "ข้อมูลด้านราคา",
                                },
                            ],
                        }),
                    };
                },
            };
        },
    });
    assert.equal(synthesis.usedFallback, true);
    assert.deepEqual(
        synthesis.sections.map((section) => section.specialist),
        ["valuation", "mechanic"]
    );
    assert.match(synthesis.sections[0].content, /เหลืองบสำหรับการตรวจสภาพ/);
    assert.match(synthesis.sections[0].content, /ข้อแลกเปลี่ยน:/);
    assert.match(synthesis.sections[0].content, /สิ่งที่ควรทำต่อ:/);
    assert.doesNotMatch(synthesis.sections[0].content, /ราคา 500,000 บาท/);
});

test("forced winner language falls back to user-owned decision wording", async () => {
    const synthesis = await synthesizeAdvisorReport({
        candidates: [car],
        results: [report("valuation"), report("mechanic")],
        question: null,
        createModel() {
            return {
                async invoke() {
                    return {
                        content: synthesisOutput({
                            conclusion:
                                "รถคันนี้ดีที่สุดและผู้ใช้ควรซื้อคันนี้",
                        }),
                    };
                },
            };
        },
    });
    assert.equal(synthesis.usedFallback, true);
    assert.doesNotMatch(
        synthesis.conclusion,
        /ดีที่สุด|ควรซื้อ/
    );
});

test("a single specialist cannot create a disagreement", async () => {
    const synthesis = await synthesizeAdvisorReport({
        candidates: [car],
        results: [report("valuation")],
        question: null,
        createModel() {
            return {
                async invoke() {
                    return {
                        content: synthesisOutput({
                            sections: [
                                {
                                    specialist: "valuation",
                                    title: "ราคา",
                                    content: "ข้อมูลด้านราคา",
                                },
                            ],
                        }),
                    };
                },
            };
        },
    });
    assert.equal(synthesis.usedFallback, true);
    assert.deepEqual(synthesis.disagreements, []);
});

test("general overview uses one model response without specialist sections", async () => {
    let calls = 0;
    const synthesis = await generateAdvisorOverview({
        candidates: [car],
        profileSummary: "งบไม่เกิน 600,000 บาท",
        question: "ขอคำแนะนำจากผู้เชี่ยวชาญ",
        createModel() {
            return {
                async invoke() {
                    calls += 1;
                    return { content: JSON.stringify({
                        overview: "Car 1 อยู่ในงบและมีปีรถกับเลขไมล์สำหรับใช้เปรียบเทียบ",
                        tradeoffs: ["ราคากับเลขไมล์ควรพิจารณาควบคู่กัน"],
                        verificationItems: ["ตรวจสภาพรถจริงก่อนตัดสินใจ"],
                        nextStep: "เลือกขอคำแนะนำเฉพาะด้านที่ต้องการเจาะลึกได้",
                    }) };
                },
            };
        },
    });
    assert.equal(calls, 1);
    assert.equal(synthesis.sections.length, 0);
    assert.equal(synthesis.usedFallback, false);
});

test("general overview sanitizes user-facing body-type terms", async () => {
    const synthesis = await generateAdvisorOverview({
        candidates: [car],
        profileSummary: "ต้องการรถสำหรับเดินทางไปทำงาน",
        question: "ขอภาพรวม",
        createModel() {
            return {
                async invoke() {
                    return { content: JSON.stringify({
                        overview: "Car 1 รถSUV คันนี้มีข้อมูลที่น่าสนใจ",
                        tradeoffs: ["รถ sedan ควรพิจารณาการใช้งานจริง"],
                        verificationItems: ["mileageKm missing"],
                        nextStep: "ตรวจสอบข้อมูลก่อนตัดสินใจ",
                    }) };
                },
            };
        },
    });
    const text = [
        synthesis.introduction,
        ...synthesis.disagreements,
        ...synthesis.missingData,
        synthesis.conclusion,
    ].join("\n");

    assert.match(text, /รถอเนกประสงค์/);
    assert.match(text, /รถเก๋ง/);
    assert.match(text, /เลขไมล์ ยังไม่มีข้อมูล/);
    assert.doesNotMatch(text, /SUV|sedan|mileageKm|missing/i);
});

test("overview falls back to every exact title when the model translates or shortens names", async () => {
    const secondCar = { ...car, carId: "car-2", title: "MAZDA CX-30 SP" };
    const synthesis = await generateAdvisorOverview({
        candidates: [car, secondCar],
        profileSummary: "ต้องการรถสำหรับเดินทางไปทำงาน",
        question: "ขอภาพรวม",
        createModel() {
            return {
                async invoke() {
                    return { content: JSON.stringify({
                        overview: "ไอซูซุดีแม็กซ์และมาสด้า CX-30 เป็นตัวเลือกที่น่าสนใจ",
                        tradeoffs: ["ควรเปรียบเทียบราคาและเลขไมล์"],
                        verificationItems: ["ตรวจสภาพรถจริงก่อนตัดสินใจ"],
                        nextStep: "เลือกขอคำแนะนำเฉพาะด้านได้",
                    }) };
                },
            };
        },
    });

    assert.equal(synthesis.usedFallback, true);
    assert.match(synthesis.introduction, /Car 1/);
    assert.match(synthesis.introduction, /MAZDA CX-30 SP/);
    assert.doesNotMatch(synthesis.introduction, /ไอซูซุดีแม็กซ์/);
});

test("overview requires every exact title in the overview field itself", async () => {
    const secondCar = { ...car, carId: "car-2", title: "MAZDA CX-30 SP" };
    const synthesis = await generateAdvisorOverview({
        candidates: [car, secondCar],
        profileSummary: "ต้องการรถสำหรับเดินทางไปทำงาน",
        question: "ขอภาพรวม",
        createModel() {
            return {
                async invoke() {
                    return { content: JSON.stringify({
                        overview: "มีตัวเลือกที่น่าสนใจและควรตรวจสภาพรถจริง",
                        tradeoffs: ["Car 1 และ MAZDA CX-30 SP มีข้อมูลให้เปรียบเทียบ"],
                        verificationItems: ["ตรวจสภาพรถจริงก่อนตัดสินใจ"],
                        nextStep: "เลือกขอคำแนะนำเฉพาะด้านได้",
                    }) };
                },
            };
        },
    });

    assert.equal(synthesis.usedFallback, true);
    assert.match(synthesis.introduction, /Car 1/);
    assert.match(synthesis.introduction, /MAZDA CX-30 SP/);
});

test("adding one specialist preserves overview and previous specialist results", () => {
    const merged = mergeSpecialistSynthesis({
        synthesis: {
            introduction: "ภาพรวมเดิม",
            sections: [],
            disagreements: ["ข้อแลกเปลี่ยนเดิม"],
            missingData: [],
            conclusion: "เลือกเจาะลึกได้",
            usedFallback: false,
        },
        results: [report("usage"), report("mechanic")],
    });
    assert.equal(merged.introduction, "ภาพรวมเดิม");
    assert.deepEqual(merged.sections.map((section) => section.specialist), [
        "usage",
        "mechanic",
    ]);
    assert.deepEqual(merged.disagreements, ["ข้อแลกเปลี่ยนเดิม"]);
});

test("saving a report preserves other profile scopes in one transaction", async () => {
    const profile = createDefaultRecommendationProfile();
    profile.wishlist.push({
        vehicleId: "car-1",
        searchId: "search-1",
        facts: {
            carId: "car-1",
            title: null,
            price: 500000,
            year: 2022,
            mileageKm: 20000,
            bodyType: "sedan",
            brand: "Toyota",
            model: "Test",
            fuel: null,
            transmission: "auto",
            features: [],
            highlights: [],
        },
        selectedAt: "2026-07-28T00:00:00.000Z",
    });
    const report = {
        reportId: "report-1",
        searchId: "search-1",
        cycleId: "cycle-1",
        mode: "single",
        question: null,
        candidateVehicleIds: ["car-1"],
        results: [],
        synthesis: {
            introduction: "บทนำ",
            sections: [],
            disagreements: [],
            missingData: [],
            conclusion: "สรุป",
            usedFallback: false,
        },
        status: "completed",
        createdAt: "2026-07-28T00:00:00.000Z",
        updatedAt: "2026-07-28T00:00:00.000Z",
    };
    const calls = [];
    let writtenProfile = null;
    const client = {
        async query(sql, values = []) {
            calls.push(String(sql).trim().split(/\s+/).slice(0, 2).join(" "));
            if (String(sql).includes("SELECT rp.current_profile")) {
                return {
                    rows: [
                        {
                            current_profile: profile,
                            last_extracted_profile: profile,
                        },
                    ],
                };
            }
            if (String(sql).includes("UPDATE chat_recommendation_profiles")) {
                writtenProfile = JSON.parse(values[1]);
            }
            return { rows: [] };
        },
        release() {},
    };
    await saveAdvisorReport({
        pool: { async connect() { return client; } },
        sessionId: "11111111-1111-4111-8111-111111111111",
        userId: "22222222-2222-4222-8222-222222222222",
        report,
        operation: "analyze",
    });
    assert.equal(writtenProfile.wishlist[0].vehicleId, "car-1");
    assert.equal(writtenProfile.advisorReports[0].reportId, "report-1");
    assert.equal(calls[0], "BEGIN");
    assert.equal(calls.at(-1), "COMMIT");
});
