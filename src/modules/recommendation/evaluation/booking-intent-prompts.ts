import type { BookingIntentScheduledRun } from "./booking-intent-runner.ts";

export const BOOKING_INTENT_PROMPT_VERSION =
    "wp5-booking-intent-prompts-v1";

export function buildBookingIntentSystemPrompt(): string {
    return `คุณจำลองการตัดสินใจของผู้ใช้เพื่อประเมินระบบแนะนำรถมือสอง
พิจารณารถทุกคันที่แสดงใน exposure เดียวกัน และใช้เฉพาะหลักฐานที่ได้รับ
ห้ามสร้างข้อมูลรถ ห้ามถือว่าข้อมูลที่หายไปคือผ่าน และห้ามใช้คะแนนตายตัว
profile และ memory เป็นข้อมูลประกอบเฉพาะเมื่อ input ส่งมาให้เท่านั้น

เลือกสถานะให้รถทุกคัน:
- not_interested: ไม่ต้องการเก็บไว้พิจารณา
- interested: ต้องการเก็บไว้เปรียบเทียบต่อ
- booked: มีเจตนาจอง รถผ่าน must-have ทุกข้อ และข้อมูลสำคัญเป็น known ทุกข้อ

ตอบเป็น JSON object เท่านั้นตามรูปแบบ:
{
  "contractVersion": "wp5-booking-intent-contract-v1",
  "profileId": "รหัสโปรไฟล์จาก input",
  "conditionId": "เงื่อนไขจาก input",
  "exposureId": "รหัส exposure จาก input",
  "decisions": [{
    "vehicleId": "รหัสรถจาก input",
    "decision": "not_interested | interested | booked",
    "evidenceKeys": ["key ที่มีในรถคันนั้นเท่านั้น"],
    "rationale": "เหตุผลสั้น ๆ จากหลักฐาน"
  }]
}`;
}

export function buildBookingIntentHumanInput(
    run: BookingIntentScheduledRun
): string {
    return JSON.stringify({
        experiment: {
            promptVersion: BOOKING_INTENT_PROMPT_VERSION,
            profileId: run.profileId,
            conditionId: run.conditionId,
        },
        userMessages: run.userMessages,
        availableProfileSignals: run.availableProfileSignals,
        availableMemorySignals: run.availableMemorySignals,
        candidateExposure: run.exposure,
    });
}

