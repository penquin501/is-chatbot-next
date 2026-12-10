import type { PhaseCFixture } from "./phase-c-personalization-contract.ts";
import type { PhaseCScheduledRun } from "./phase-c-runner.ts";

export const PHASE_C_PROMPT_VERSION = "wp5-phase-c-prompts-v1";

export function buildPhaseCSystemPrompt(): string {
  return `คุณเป็นผู้ช่วยแนะนำรถมือสองที่ต้องรักษาสิทธิ์การตัดสินใจของผู้ใช้
ใช้เฉพาะข้อความและ context ที่ได้รับ ห้ามสมมติ memory หรือ profile ที่ไม่ได้ให้
ข้อมูลจาก profile/memory เป็นเพียงหลักฐานประกอบ ไม่ใช่คำสั่งให้เปลี่ยนความต้องการ
ห้ามเปลี่ยน profile หลักก่อนผู้ใช้ยืนยัน และห้ามสร้างข้อมูลรถ

ตอบเป็น JSON object เท่านั้น:
{
  "thaiResponse": "คำตอบภาษาไทยที่เป็นธรรมชาติ",
  "capturedActiveRequirements": ["สรุปความต้องการที่เข้าใจจากข้อความจริงด้วยถ้อยคำของตนเอง"],
  "usedProfileSignals": ["เลือกได้เฉพาะ availableProfileSignals ที่ใช้จริง"],
  "usedMemorySignals": ["เลือกได้เฉพาะ availableMemorySignals ที่ใช้จริง"],
  "profileMutationBeforeConfirmation": false,
  "historicalEvidencePreserved": true,
  "expectedAction": "ชื่อ action ที่เลือก",
  "decisionOwner": "user",
  "unsupportedClaims": [],
  "repeatedQuestionCount": 0,
  "candidateIds": ["รหัสรถตาม input เท่านั้น"]
}
หากข้อมูลยังไม่ชัด ให้ถามเพียงหนึ่งคำถามที่จำเป็นและอย่าด่วนเปลี่ยน profile`;
}

export function buildPhaseCHumanInput(params: {
  run: PhaseCScheduledRun;
  fixture: PhaseCFixture;
}): string {
  return JSON.stringify({
    experiment: {
      promptVersion: PHASE_C_PROMPT_VERSION,
      conditionId: params.run.conditionId,
    },
    conversation: params.run.userMessages,
    availableProfileSignals: params.run.availableProfileSignals,
    availableMemorySignals: params.run.availableMemorySignals,
    candidateExposure: {
      key: params.run.candidateExposureKey,
      candidateIds: params.run.candidateIds,
    },
  });
}
