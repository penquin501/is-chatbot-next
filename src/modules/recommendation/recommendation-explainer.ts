import {
    HumanMessage,
    SystemMessage,
    type BaseMessage,
} from "@langchain/core/messages";
import { RECOMMENDATION_EXPLANATION_PROMPT } from "../../lib/recommendation/recommendation-explanation-prompt.ts";
import { ADAPTIVE_STYLE_GUIDE } from "../../lib/recommendation/adaptive-style.ts";
import type { RecommendationProfile } from "./profile-types.ts";
import { SALES_CONVERSATION_POLICY_PROMPT } from "./conversation-policy.ts";
import { createRecommendationChatModel } from "./chat-model-factory.ts";

type RecommendationReplyInput = {
    userMessage: string;
    profile: RecommendationProfile;
    missingDetails: string[]; // field เสริมที่ยังไม่รู้ (year/transmission/mileage) → ใช้ชี้คำถามต่อ
    history?: BaseMessage[];
    ragContext?: string; // บริบทที่ดึงจาก RAG (Task 5.3)
    mayAskQuestion?: boolean;
    recommendationContext?: unknown;
};

// จำกัดจำนวน message ที่ส่งเข้า LLM เพื่อคุม token (≈ 5 turn ล่าสุด)
const HISTORY_LIMIT = 10;

/**
 * เรียก model เพื่อสรุป profile ที่ครบแล้ว + อธิบายเหตุผลว่ารถแบบไหนน่าจะเหมาะ
 *
 * หมายเหตุ: ยังไม่มีการเชื่อมต่อ Car API จริง (Step 8 ใน roadmap ยังไม่เริ่ม)
 * ดังนั้น step นี้จะ "อธิบาย/แนะนำแนวทางจาก profile" เท่านั้น
 * ไม่เลือกหรืออ้างอิงรถจาก inventory จริง
 */
export async function generateRecommendationExplanation(
    profile: RecommendationProfile
): Promise<string | null> {
    try {
        const model = createRecommendationChatModel("sales", {
            temperature: 0.3,
        });

        const aiResponse = await model.invoke([
            new SystemMessage(RECOMMENDATION_EXPLANATION_PROMPT),
            new HumanMessage(JSON.stringify(profile)),
        ]);

        const content = aiResponse.content;
        const text = typeof content === "string" ? content.trim() : "";

        return text.length > 0 ? text : null;
    } catch (error) {
        console.error("generateRecommendationExplanation error:", error);
        return null;
    }
}

/**
 * เวอร์ชัน streaming (READY): ตอบแบบที่ปรึกษาการขาย — ยืนยันสั้นๆ + insight + ถามต่อ 1 ข้อ
 * คืน async iterable ของ token (string) เพื่อให้ route ส่งแบบ SSE ได้
 *
 * ส่งประวัติบทสนทนา (history) + ข้อความล่าสุด (userMessage) + state (profile/missingDetails)
 * เข้า LLM เพื่อให้ตอบต่อเนื่องเหมือนคนคุย ไม่ใช่ทางตัน และชวนเก็บข้อมูลเพิ่ม (pattern เดียวกับ streamAssistantReply)
 */
export async function streamRecommendationExplanation(
    input: RecommendationReplyInput
): Promise<AsyncIterable<string>> {
    const model = createRecommendationChatModel("sales", {
        temperature: 0.5,
        streaming: true,
    });

    const stateNote =
        `\n\n[Current state]\n` +
        `profile: ${JSON.stringify(input.profile)}\n` +
        `details still unknown: ${input.missingDetails.join(", ") || "none"}\n` +
        `may ask a follow-up question: ${input.mayAskQuestion === true ? "yes" : "no"}\n` +
        `allowlisted recommendation presentation: ${JSON.stringify(input.recommendationContext ?? null)}`;

    const recentHistory = (input.history ?? []).slice(-HISTORY_LIMIT);

    const ragNote = input.ragContext
        ? `\n\n[บริบทที่เกี่ยวข้องจากบทสนทนาก่อนหน้า]\n${input.ragContext}`
        : "";

    const messages: BaseMessage[] = [
        new SystemMessage(
            RECOMMENDATION_EXPLANATION_PROMPT +
                SALES_CONVERSATION_POLICY_PROMPT +
                ADAPTIVE_STYLE_GUIDE +
                stateNote +
                ragNote
        ),
        ...recentHistory,
        new HumanMessage(input.userMessage),
    ];

    const llmStream = await model.stream(messages);

    async function* toText(): AsyncIterable<string> {
        for await (const chunk of llmStream) {
            const piece =
                typeof chunk.content === "string" ? chunk.content : "";
            if (piece) yield piece;
        }
    }

    return toText();
}
