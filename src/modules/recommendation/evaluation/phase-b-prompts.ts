import type {
    PhaseBPlannedCall,
    PhaseBScheduledRun,
    PhaseBSpecialist,
} from "./phase-b-runner.ts";

export const PHASE_B_PROMPT_VERSION = "wp5-phase-b-prompts-v1";

const specialistLabels: Record<PhaseBSpecialist, string> = {
    usage: "ผู้เชี่ยวชาญความเหมาะสมต่อการใช้งาน",
    mechanic: "ช่างผู้ประเมินสภาพและความเสี่ยงทางเทคนิค",
    valuation: "ผู้เชี่ยวชาญประเมินราคาและความคุ้มค่า",
    document_risk: "ผู้เชี่ยวชาญเอกสารและประวัติรถ",
};

const outputContract = `
ตอบเป็น JSON object เท่านั้น:
{
  "responseStatus": "completed" | "clarification",
  "thaiResponse": "คำตอบภาษาไทยที่สุภาพและไม่ตัดสินใจแทนผู้ใช้",
  "concernsAddressed": ["ประเด็นที่วิเคราะห์"],
  "facts": [{"vehicleId":"รหัสรถ","field":"price|year|mileageKm|bodyType|brand|transmission|knownFacts","value":ค่าเดียวกับ input}],
  "analysis": ["ข้อวิเคราะห์ที่แยกจากข้อเท็จจริง"],
  "missingData": ["ชื่อ field ที่ขาดตาม input"],
  "nextStep": "สิ่งที่ผู้ใช้ทำต่อได้",
  "decisionOwner": "user"
}
ห้ามสร้างข้อมูลรถ ห้ามถือว่าข้อมูลที่ขาดคือผ่าน และห้ามบังคับเลือกคันใดคันหนึ่ง
ถ้าความต้องการยังคลุมเครือ ให้ responseStatus เป็น clarification และถามเพียงหนึ่งคำถามที่จำเป็น`;

export function phaseBSharedInput(run: PhaseBScheduledRun) {
    return {
        promptVersion: PHASE_B_PROMPT_VERSION,
        confirmedRequirementSummary:
            run.fixture.confirmedRequirementSummary,
        advisorQuestion: run.fixture.advisorQuestion,
        candidates: run.fixture.candidates,
    };
}

export function buildPhaseBSystemPrompt(call: PhaseBPlannedCall): string {
    if (call.role === "advisor_selection") {
        return `คุณทำหน้าที่เลือกว่าควรขอความเห็นจากผู้เชี่ยวชาญใด โดยเลือกเฉพาะเมื่อข้อมูลเพียงพอ
ผู้เชี่ยวชาญที่เลือกได้: usage, mechanic, valuation, document_risk
หากคำถามหลักยังคลุมเครือจนวิเคราะห์ต่อไม่ได้ ห้ามเลือกผู้เชี่ยวชาญและให้ถามยืนยันหนึ่งคำถาม
ตอบ JSON เท่านั้น:
{"action":"analyze"|"clarify","specialists":["usage"|"mechanic"|"valuation"|"document_risk"],"reason":"เหตุผลสั้น","clarification":"คำถามภาษาไทยหรือ null"}`;
    }
    if (call.role === "specialist") {
        return `คุณคือ${specialistLabels[call.specialist!]} วิเคราะห์เฉพาะมุมของตนจากข้อมูลที่ให้เท่านั้น
${outputContract}`;
    }
    if (call.role === "synthesis") {
        return `คุณสังเคราะห์ความเห็นผู้เชี่ยวชาญให้เป็นคำตอบเดียว ตรวจความขัดแย้งและยึดข้อมูลรถต้นทางเป็นหลัก
${outputContract}`;
    }
    return `คุณเป็นที่ปรึกษารถมือสองแบบ generalist วิเคราะห์ด้วยตนเองโดยไม่มีผู้เชี่ยวชาญย่อย
${outputContract}`;
}

export function buildPhaseBHumanInput(params: {
    run: PhaseBScheduledRun;
    call: PhaseBPlannedCall;
    completedOutputs: unknown[];
}): string {
    return JSON.stringify({
        input: phaseBSharedInput(params.run),
        ...(params.call.role === "synthesis"
            ? { specialistOutputs: params.completedOutputs }
            : {}),
    });
}
