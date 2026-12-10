import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { INTENT_ROUTER_PROMPT } from "../../lib/recommendation/intent-router-prompt.ts";
import { createRecommendationChatModel } from "./chat-model-factory.ts";

/**
 * เจตนาของข้อความ user (scope gate)
 * - in_scope  : เกี่ยวกับการแนะนำรถ → เข้า pipeline เก็บ profile ตามปกติ
 * - off_topic : ไม่เกี่ยวกับรถ/ระบบ → ตอบปฏิเสธหมวด A
 * - forbidden : เรื่องซื้อขาย/ต้นทุน/ต่อรอง → ตอบปฏิเสธหมวด B (ห้ามตอบเด็ดขาด)
 * - refer_specialist : เกี่ยวกับการซื้อรถจริง (ผ่อน/โปรโมชั่น/ประกัน/ภาษี/อู่ซ่อม)
 *                      แต่ระบบไม่มีข้อมูล → บอกตรงๆ แล้วส่งต่อผู้เชี่ยวชาญที่ร้าน
 * - reset           : ขอเริ่มใหม่ทั้งหมด → รอการยืนยันก่อนเสมอ
 * - restart_confirm : ยืนยันคำถามเริ่มรอบใหม่
 * - restart_cancel  : ปฏิเสธคำถามเริ่มรอบใหม่
 */
export type ChatIntent =
    | "in_scope"
    | "off_topic"
    | "forbidden"
    | "refer_specialist"
    | "reset"
    | "restart_confirm"
    | "restart_cancel";

const ALLOWED_INTENTS: ChatIntent[] = [
    "in_scope",
    "off_topic",
    "forbidden",
    "refer_specialist",
    "reset",
    "restart_confirm",
    "restart_cancel",
];

/**
 * Detects only explicit requests to abandon the current recommendation cycle.
 * A caller must still check that a previous cycle exists; a new chat should
 * treat the same words as ordinary profile input instead of asking to restart.
 */
export function isExplicitRestartRequest(message: string): boolean {
    const normalized = message.trim().replace(/\s+/g, " ");
    if (!normalized) return false;

    return [
        /(?:ขอ)?เริ่มหาใหม่/,
        /เริ่มใหม่(?:หมด|ทั้งหมด|ตั้งแต่ต้น)?/,
        /ไม่เอา.*เดิม/,
        /(?:ลืม|ยกเลิก|ล้าง|ตัดทิ้ง).*(?:เงื่อนไข|ความต้องการ).*(?:เดิม|ทั้งหมด|ใหม่|ก่อน)/,
    ].some((pattern) => pattern.test(normalized));
}

function normalizedShortAnswer(message: string): string {
    return message
        .trim()
        .replace(/(?:ครับ|ค่ะ|คะ|นะ)$/u, "")
        .replace(/[.!?]+$/u, "")
        .replace(/\s+/g, " ");
}

export function isExplicitRestartConfirmation(message: string): boolean {
    return /^(ใช่|ยืนยัน|ตกลง|เริ่มเลย|เอาเลย|โอเค)$/u.test(
        normalizedShortAnswer(message)
    );
}

export function isExplicitRestartCancellation(message: string): boolean {
    return /^(ไม่ใช่|ยกเลิก|ไม่ต้อง|ใช้แบบเดิม|เอาแบบเดิม)$/u.test(
        normalizedShortAnswer(message)
    );
}

export function resolveChatIntent(params: {
    classifiedIntent: ChatIntent;
    message: string;
    hasExistingRecommendationCycle: boolean;
    hasPendingRestart: boolean;
}): ChatIntent {
    const {
        classifiedIntent,
        message,
        hasExistingRecommendationCycle,
        hasPendingRestart,
    } = params;

    if (hasPendingRestart && isExplicitRestartConfirmation(message)) {
        return "restart_confirm";
    }

    if (hasPendingRestart && isExplicitRestartCancellation(message)) {
        return "restart_cancel";
    }

    if (!hasExistingRecommendationCycle && classifiedIntent === "reset") {
        return "in_scope";
    }

    if (hasExistingRecommendationCycle && isExplicitRestartRequest(message)) {
        return "reset";
    }

    return classifiedIntent;
}

type IntentModel = {
    invoke(messages: Array<SystemMessage | HumanMessage>): Promise<{
        content: unknown;
    }>;
};

/**
 * จัดประเภทเจตนาของข้อความก่อนเข้า flow หลัก
 * ใช้ LLM เบา (gpt-4o-mini) ตอบกลับเป็น label เดียว
 *
 * Fail-open: ถ้า LLM error หรือผลลัพธ์ไม่อยู่ในชุดที่อนุญาต → คืน "in_scope"
 * เพื่อไม่บล็อกผู้ใช้จริงเมื่อ classifier มีปัญหา (flow เดิมยังทำงานได้)
 */
export async function classifyIntent(
    message: string,
    context?: string,
    dependencies: { model?: IntentModel } = {}
): Promise<ChatIntent> {
    try {
        const model =
            dependencies.model ??
            createRecommendationChatModel("intent", {
                temperature: 0,
                maxTokens: 8,
            });

        // ถ้ามีข้อความบอทก่อนหน้า → แนบเป็นบริบท เพื่อให้เข้าใจคำตอบสั้นๆ
        // (เช่น "แบบไหนก็ได้" ที่ตอบคำถามเรื่องเกียร์ = in_scope ไม่ใช่ off_topic)
        const humanContent =
            context && context.trim() !== ""
                ? `Previous assistant message (what the bot just asked):\n"${context}"\n\nUser's reply: ${message}`
                : message;

        const aiResponse = await model.invoke([
            new SystemMessage(INTENT_ROUTER_PROMPT),
            new HumanMessage(humanContent),
        ]);

        const content = aiResponse.content;
        const text =
            typeof content === "string" ? content.trim().toLowerCase() : "";

        const matched = ALLOWED_INTENTS.find((intent) => text.includes(intent));
        return matched ?? "in_scope";
    } catch (error) {
        console.error("classifyIntent error:", error);
        return "in_scope";
    }
}
