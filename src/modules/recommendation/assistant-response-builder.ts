export type RecommendationNextAction = "ASK_MORE" | "READY";
import type { RecommendationProfile } from "./profile-types.ts";
import type { ChatIntent } from "./intent-router.ts";

// ข้อความปฏิเสธมาตรฐานตามกติกาขอบเขต (Scope Policy) ดู docs/REQUIREMENTS.md ข้อ 9
const OFF_TOPIC_MESSAGE =
    "ขออภัยครับ ผมเป็นผู้ช่วยแนะนำรถมือสองเท่านั้น จึงช่วยเรื่องนี้ไม่ได้ครับ 🙏 หากสนใจหารถ บอกงบหรือประเภทรถที่ต้องการได้เลยครับ";

const FORBIDDEN_MESSAGE =
    "ขออภัยครับ ข้อมูลส่วนนี้ผมไม่สามารถให้ได้ครับ ผมช่วยได้เฉพาะการแนะนำรถที่ตรงกับความต้องการของคุณเท่านั้นครับ";

// คำถามที่เกี่ยวกับการซื้อรถจริง แต่ระบบไม่มีข้อมูล (ผ่อน โปรโมชั่น ประกัน ภาษี อู่ซ่อม)
// ยอมรับตรงๆ ว่าไม่มีข้อมูล แล้วชี้ไปที่เจ้าหน้าที่หน้าร้าน — ไม่ใช่การปฏิเสธเพราะนอกขอบเขต
// เลี่ยงคำว่า "ผู้เชี่ยวชาญ" เพราะซ้ำกับชื่อฟีเจอร์ในระบบ (รายงานผู้เชี่ยวชาญ 4 ด้าน)
// ผู้ใช้ที่ขอฟีเจอร์นั้นจะสับสนว่าถูกไล่ไปถามคนอื่นทั้งที่ระบบทำให้ได้
const REFER_SPECIALIST_MESSAGE =
    "เรื่องนี้ผมไม่มีข้อมูลในระบบครับ แนะนำให้ติดต่อกับเจ้าหน้าที่ทางหน้าร้านโดยตรงจะได้คำตอบที่ถูกต้องกว่า — ระหว่างนี้ถ้าอยากให้ช่วยหารถต่อ บอกได้เลยครับ";

/**
 * สร้างข้อความตอบสำหรับเจตนาที่ไม่เข้า flow หลัก
 * - off_topic       : ไม่เกี่ยวกับรถเลย
 * - forbidden       : ข้อมูลธุรกิจภายในที่ห้ามเปิดเผย
 * - refer_specialist: เกี่ยวกับการซื้อรถ แต่ระบบไม่มีข้อมูล → ส่งต่อผู้เชี่ยวชาญ
 */
export function buildRefusalMessage(
    intent: Extract<ChatIntent, "off_topic" | "forbidden" | "refer_specialist">
): string {
    if (intent === "forbidden") return FORBIDDEN_MESSAGE;
    if (intent === "refer_specialist") return REFER_SPECIALIST_MESSAGE;
    return OFF_TOPIC_MESSAGE;
}

type BuildAssistantMessageParams = {
    nextAction: RecommendationNextAction;
    missingFields: string[];
    currentProfile: RecommendationProfile;
    recommendationMessage?: string | null;
    errors?: string[];
};

const budgetQuestions = [
    "งบประมาณประมาณเท่าไหร่ครับ?",
    "ตั้งงบไว้ประมาณเท่าไหร่ดีครับ?",
    "สะดวกงบประมาณประมาณไหนครับ?",
];

const preferenceQuestions = [
    "อยากได้รถประเภทไหน หรือมียี่ห้อที่สนใจไหมครับ?",
    "มีรถแบบไหนที่เล็งไว้ไหมครับ เช่น SUV หรือ sedan?",
    "สนใจยี่ห้อไหนเป็นพิเศษไหมครับ?",
];

const readyMessages = [
    "โอเคครับ ตอนนี้ผมได้ข้อมูลครบแล้ว เดี๋ยวผมช่วยแนะนำต่อในขั้นถัดไปครับ",
    "ข้อมูลครบแล้วครับ เดี๋ยวผมหาตัวเลือกที่เหมาะให้ครับ",
];

const fallbackAskMoreMessages = [
    "ขอบคุณสำหรับข้อมูลครับ ผมจะช่วยพิจารณาจากข้อมูลที่มีต่อให้ครับ",
];

export function buildAssistantMessage({
    nextAction,
    missingFields,
    currentProfile,
    recommendationMessage,
    errors = [],
}: BuildAssistantMessageParams): string {
    const brandConflicts = errors
        .filter((e) => e.startsWith("brand conflict:"))
        .map((e) => e.replace("brand conflict: ", "").replace(" is both preferred and avoided", ""));

    if (brandConflicts.length > 0) {
        const conflicted = brandConflicts.join(", ");
        return `ขออภัยครับ พบว่า ${conflicted} อยู่ทั้งในรายชื่อที่สนใจและที่ไม่ต้องการพร้อมกัน ช่วยยืนยันอีกครั้งได้ไหมครับว่าต้องการหรือไม่ต้องการ ${conflicted}?`;
    }

    const hasBudgetRangeError = errors.some((e) =>
        e.includes("budgetMin must be less than or equal to budgetMax")
    );
    if (hasBudgetRangeError) {
        return "ดูเหมือนงบขั้นต่ำมากกว่างบสูงสุดครับ ช่วยบอกช่วงงบใหม่อีกครั้งได้ไหมครับ? เช่น งบไม่เกิน 500,000 หรือ งบ 300,000–600,000";
    }

    if (nextAction === "READY") {
        if (recommendationMessage) {
            return `${readyMessages[0]}\n\n${recommendationMessage}`;
        }

        return readyMessages[0];
    }

    const brand = currentProfile.preferredBrands?.[0];
    if (missingFields.includes("budget")) {
        if (brand) {
            return `สนใจ ${brand} ใช่ไหมครับ งบประมาณประมาณเท่าไหร่ครับ?`;
        }

        return budgetQuestions[0];
    }

    if (missingFields.includes("preference")) {
        return preferenceQuestions[0];
    }

    return fallbackAskMoreMessages[0];
}

export function buildGuardedConversationFallback(params: {
    missingFields: string[];
}): string {
    if (params.missingFields.includes("year")) {
        return "เข้าใจความต้องการเบื้องต้นแล้วครับ คุณมีช่วงปีรถที่ต้องการเป็นพิเศษไหมครับ?";
    }
    if (params.missingFields.includes("transmission")) {
        return "เข้าใจความต้องการเบื้องต้นแล้วครับ ต้องการเกียร์อัตโนมัติหรือเกียร์ธรรมดาครับ?";
    }
    if (params.missingFields.includes("mileage")) {
        return "เข้าใจความต้องการเบื้องต้นแล้วครับ มีเลขไมล์สูงสุดที่รับได้ไหมครับ?";
    }
    if (params.missingFields.includes("budget")) {
        return budgetQuestions[0];
    }
    if (params.missingFields.includes("preference")) {
        return preferenceQuestions[0];
    }

    return "ขอบคุณสำหรับข้อมูลครับ ผมจะยึดความต้องการที่คุณระบุและช่วยพิจารณาจากข้อมูลรถที่ตรวจสอบได้ครับ";
}
