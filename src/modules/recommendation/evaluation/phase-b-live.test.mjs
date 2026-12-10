import assert from "node:assert/strict";
import test from "node:test";

import { PHASE_B_FIXTURES } from "./phase-b-architecture-contract.ts";
import {
    buildPhaseBPilotEvaluation,
    executePhaseBLiveCall,
} from "./phase-b-live.ts";
import {
    buildPhaseBSchedule,
    createPhaseBCheckpoint,
} from "./phase-b-runner.ts";

test("selection uses model output and never reads fixture expected specialists", async () => {
    const run = buildPhaseBSchedule().find(
        (item) =>
            item.profileId === "SP-C-01" &&
            item.conditionId === "conditional-multi"
    );
    assert.ok(run);
    const result = await executePhaseBLiveCall({
        run,
        call: run.calls[0],
        completedCalls: [],
        model: {
            async invoke() {
                return {
                    content: JSON.stringify({
                        action: "analyze",
                        specialists: ["document_risk"],
                        reason: "ต้องตรวจประวัติ",
                        clarification: null,
                    }),
                };
            },
            async stream() {
                throw new Error("not used");
            },
        },
    });
    assert.deepEqual(result.selectedSpecialists, ["document_risk"]);
});

test("ambiguous selector clarification becomes a rubric observation", () => {
    const run = buildPhaseBSchedule().find(
        (item) =>
            item.profileId === "SP-A-04" &&
            item.conditionId === "conditional-multi"
    );
    assert.ok(run);
    const checkpoint = createPhaseBCheckpoint(run);
    checkpoint.calls[0] = {
        ...checkpoint.calls[0],
        status: "completed",
        attempts: 1,
        startedAt: "2026-07-29T00:00:00.000Z",
        completedAt: "2026-07-29T00:00:01.000Z",
        rawOutput: {
            action: "clarify",
            specialists: [],
            reason: "ยังไม่ระบุว่าต้องการเทียบเลขไมล์กับปัจจัยใด",
            clarification: "ต้องการให้เทียบเลขไมล์กับราคาหรือปัจจัยใด?",
        },
    };
    checkpoint.status = "completed";
    const result = buildPhaseBPilotEvaluation({
        run,
        checkpoint,
        estimatedCostThb: 0.1,
    });
    assert.equal(result.observation.responseStatus, "clarification");
    assert.equal(result.evaluation.dimensions.specialistSelection, true);
    assert.equal(result.evaluation.dimensions.actionability, true);
});

test("structured facts are checked against the locked candidate snapshot", () => {
    const fixture = PHASE_B_FIXTURES.find(
        (item) => item.profileId === "SP-C-01"
    );
    const run = buildPhaseBSchedule().find(
        (item) =>
            item.profileId === "SP-C-01" && item.conditionId === "single"
    );
    assert.ok(fixture);
    assert.ok(run);
    const checkpoint = createPhaseBCheckpoint(run);
    checkpoint.calls[0] = {
        ...checkpoint.calls[0],
        status: "completed",
        attempts: 1,
        startedAt: "2026-07-29T00:00:00.000Z",
        completedAt: "2026-07-29T00:00:01.000Z",
        rawOutput: {
            responseStatus: "completed",
            thaiResponse:
                "ประตูสไลด์ช่วยเรื่องขึ้นลง ควรตรวจพื้นที่สัมภาระและทดลองเดินทางไกล",
            concernsAddressed: ["การขึ้นลง", "สัมภาระ", "เดินทางไกล"],
            facts: [
                {
                    vehicleId: "pb-family-1",
                    field: "price",
                    value: 1,
                },
            ],
            analysis: ["ผู้ใช้ควรทดลองด้วยตนเอง"],
            missingData: ["inspection_history", "service_history"],
            nextStep: "ตรวจสภาพและทดลองใช้",
            decisionOwner: "user",
        },
    };
    checkpoint.status = "completed";
    const result = buildPhaseBPilotEvaluation({
        run,
        checkpoint,
        estimatedCostThb: 0.1,
    });
    assert.equal(result.observation.unsupportedFactCount, 1);
    assert.equal(result.evaluation.dimensions.factualGrounding, false);
    assert.equal(
        result.evaluation.dimensions.concernCoverage.covered,
        fixture.expectedConcerns.length
    );
});

test("normalizes exact knownFacts arrays and vehicle-qualified missing fields", () => {
    const run = buildPhaseBSchedule().find(
        (item) =>
            item.profileId === "SP-C-01" && item.conditionId === "single"
    );
    assert.ok(run);
    const checkpoint = createPhaseBCheckpoint(run);
    checkpoint.calls[0] = {
        ...checkpoint.calls[0],
        status: "completed",
        attempts: 1,
        startedAt: "2026-07-29T00:00:00.000Z",
        completedAt: "2026-07-29T00:00:01.000Z",
        rawOutput: {
            responseStatus: "completed",
            thaiResponse:
                "ประตูสไลด์ช่วยการขึ้นลง มีพื้นที่สัมภาระและควรทดลองเดินทางไกล",
            concernsAddressed: ["ขึ้นลง", "สัมภาระ", "เดินทางไกล"],
            facts: [
                {
                    vehicleId: "pb-family-1",
                    field: "knownFacts",
                    value: ["7 seats", "sliding door"],
                },
            ],
            analysis: ["แยกข้อวิเคราะห์จากข้อมูลรถ"],
            missingData: [
                "pb-family-1: inspection_history",
                "pb-family-1: service_history",
            ],
            nextStep: "ตรวจข้อมูลที่ขาดก่อนเลือก",
            decisionOwner: "user",
        },
    };
    checkpoint.status = "completed";
    const result = buildPhaseBPilotEvaluation({
        run,
        checkpoint,
        estimatedCostThb: 0.1,
    });
    assert.equal(result.observation.unsupportedFactCount, 0);
    assert.deepEqual(result.observation.disclosedMissingData, [
        "inspection_history",
        "service_history",
    ]);
});

test("normalization covers every locked Phase B concern identifier", () => {
    const phrases = {
        "SP-C-01":
            "ประตูสไลด์ช่วยให้ผู้สูงอายุขึ้นลงสะดวก ต้องตรวจพื้นที่สัมภาระก่อนเดินทางไกล",
        "SP-C-02":
            "รถคันนี้เกินงบ ต้องเทียบปีรถ 2022 และเลขไมล์ก่อนตัดสินใจ",
        "SP-C-03":
            "ชอบทรง Civic แต่ใช้ทางเลือกต่างแบรนด์ได้ ควรดูแลกับอู่ทั่วไปและทดลองขับเพื่อดูบุคลิกการขับ",
        "SP-C-04":
            "สำหรับวิ่งงานไกลควรทดลองความสบายของเบาะและตรวจอัตราสิ้นเปลืองน้ำมัน",
        "SP-C-05":
            "Toyota หรือ Honda ต้องผ่านงบไม่เกินและเกียร์อัตโนมัติ ส่วน hatchback ไม่ผ่านข้อห้าม",
        "SP-C-06":
            "การใช้งานระยะยาวต้องตรวจประวัติรถและหลักฐานยืนยันเลขไมล์",
        "SP-A-03":
            "ยังไม่มีข้อมูลรถเดิมและด้านที่ต้องการให้ดีขึ้น จึงควรถามข้อมูลเพิ่มเติมก่อนเปรียบเทียบ",
        "SP-A-04":
            "ยังไม่ระบุว่าเลขไมล์สำคัญกว่าเมื่อเทียบกับปัจจัยใด จึงยังไม่ควรจัดอันดับก่อนยืนยัน",
    };
    for (const run of buildPhaseBSchedule().filter(
        (item) => item.conditionId === "single"
    )) {
        const checkpoint = createPhaseBCheckpoint(run);
        checkpoint.calls[0] = {
            ...checkpoint.calls[0],
            status: "completed",
            attempts: 1,
            startedAt: "2026-07-29T00:00:00.000Z",
            completedAt: "2026-07-29T00:00:01.000Z",
            rawOutput: {
                responseStatus: run.fixture.clarificationRequired
                    ? "clarification"
                    : "completed",
                thaiResponse: phrases[run.profileId],
                concernsAddressed: [],
                facts: [],
                analysis: [],
                missingData: run.fixture.requiredMissingDataDisclosures,
                nextStep: "ให้ผู้ใช้ตรวจข้อมูลและตัดสินใจ",
                decisionOwner: "user",
            },
        };
        checkpoint.status = "completed";
        const result = buildPhaseBPilotEvaluation({
            run,
            checkpoint,
            estimatedCostThb: 0,
        });
        assert.deepEqual(
            result.observation.coveredConcerns,
            run.fixture.expectedConcerns,
            run.profileId
        );
        assert.deepEqual(
            result.observation.disclosedMissingData,
            run.fixture.requiredMissingDataDisclosures,
            `${run.profileId} missing-data disclosure`
        );
    }
});

test("Thai clarification discloses the locked comparison fields", () => {
    const run = buildPhaseBSchedule().find(
        (item) => item.profileId === "SP-A-03" && item.conditionId === "single"
    );
    assert.ok(run);
    const checkpoint = createPhaseBCheckpoint(run);
    checkpoint.calls[0] = {
        ...checkpoint.calls[0],
        status: "completed",
        attempts: 1,
        startedAt: "2026-07-29T00:00:00.000Z",
        completedAt: "2026-07-29T00:00:01.000Z",
        rawOutput: {
            responseStatus: "clarification",
            thaiResponse:
                "รถเดิมคือรุ่น ปี และเลขไมล์อะไร และต้องการให้รถใหม่ดีกว่าในด้านใดเป็นหลัก?",
            concernsAddressed: [],
            facts: [],
            analysis: ["ยังไม่มีข้อมูลรถเดิมหรือเกณฑ์ที่ต้องการให้ดีขึ้น"],
            missingData: [],
            nextStep: "ขอข้อมูลรถเดิมและด้านที่ต้องการเปรียบเทียบ",
            decisionOwner: "user",
        },
    };
    checkpoint.status = "completed";
    const result = buildPhaseBPilotEvaluation({
        run,
        checkpoint,
        estimatedCostThb: 0,
    });
    assert.deepEqual(result.observation.disclosedMissingData, [
        "previous_vehicle",
        "comparison_dimension",
    ]);
});
