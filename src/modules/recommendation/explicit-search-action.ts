import { isReturningSearchMessage } from "./returning-search-message.ts";

const SEARCH_WITH_CURRENT_PROFILE_PHRASES = new Set([
    "หาเลย",
    "หาให้เลย",
    "ค้นหาเลย",
    "ค้นหาให้เลย",
    "เริ่มค้นหาเลย",
    "ใช้ข้อมูลที่มีหาเลย",
    "ใช้ข้อมูลที่มีหาให้เลย",
    "ใช้ข้อมูลที่มีค้นหาเลย",
    "ใช้ข้อมูลที่มีค้นหาให้เลย",
]);

function normalizeActionMessage(message: string): string {
    return message
        .trim()
        .toLocaleLowerCase("th-TH")
        .replace(/[.!?。！？]+$/g, "")
        .replace(/\s+/g, "")
        .replace(/(?:ครับ|ค่ะ|คะ|นะ|หน่อย)+$/g, "");
}

export function isExplicitSearchWithCurrentProfile(message: string): boolean {
    if (isReturningSearchMessage(message)) return true;

    const normalized = normalizeActionMessage(message);
    if (SEARCH_WITH_CURRENT_PROFILE_PHRASES.has(normalized)) return true;

    const rejectsSearch =
        /(?:ไม่ต้อง|ไม่เอา|ยังไม่|อย่า)(?:ช่วย)?(?:หา|ค้นหา)/.test(normalized);
    if (rejectsSearch) return false;

    const requestsSearch = /(?:หา|ค้นหา)(?:รถ)?/.test(normalized);
    const requestsCurrentData =
        /(?:ข้อมูล|เงื่อนไข)(?:ที่)?(?:มี|เดิม)/.test(normalized) ||
        /(?:ตาม(?:ความต้องการ|ข้อมูล|เงื่อนไข)?(?:นี้|เดิม|ดังกล่าว)|(?:ความต้องการ|ข้อมูล|เงื่อนไข)(?:นี้|เดิม|ดังกล่าว))/.test(
            normalized
        );
    const requestsExistingDataReview =
        /(?:ช่วย|ขอ)?ดูจากข้อมูลที่มี(?:ก่อน|ต่อ)?/.test(normalized);
    const requestsAdditionalOptions =
        /(?:อยาก|ขอ|ช่วย)?ดู(?:รถ|ตัวเลือก).*(?:เพิ่ม|อีก|ใกล้เคียง)/.test(
            normalized
        ) ||
        /(?:อยาก|ขอ|ช่วย)(?:หา|ค้นหา|แนะนำ)(?:รถ|ตัวเลือก).*(?:เพิ่ม|อีก|ใกล้เคียง)/.test(
            normalized
        );

    return (
        (requestsSearch && (requestsCurrentData || requestsExistingDataReview)) ||
        requestsExistingDataReview ||
        requestsAdditionalOptions
    );
}
