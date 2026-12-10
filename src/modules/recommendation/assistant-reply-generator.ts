import {
    HumanMessage,
    SystemMessage,
    type BaseMessage,
} from "@langchain/core/messages";
import { ASSISTANT_REPLY_PROMPT } from "@/lib/recommendation/assistant-reply-prompt";
import { ADAPTIVE_STYLE_GUIDE } from "@/lib/recommendation/adaptive-style";
import type { RecommendationProfile } from "@/modules/recommendation/profile-types";
import {
    buildClarificationTargetNote,
    SALES_CONVERSATION_POLICY_PROMPT,
} from "@/modules/recommendation/conversation-policy";
import { createRecommendationChatModel } from "@/modules/recommendation/chat-model-factory";

type AssistantReplyInput = {
    userMessage: string;
    profile: RecommendationProfile;
    missingFields: string[];
    history?: BaseMessage[]; // บทสนทนา turn ก่อนหน้า (เรียงเก่า→ใหม่)
    ragContext?: string; // บริบทที่ดึงจาก RAG (Task 5.3)
    recommendationContext?: unknown;
    clarificationTarget?: string;
};

// จำกัดจำนวน message ที่ส่งเข้า LLM เพื่อคุม token (≈ 5 turn ล่าสุด)
const HISTORY_LIMIT = 10;

/**
 * เวอร์ชัน streaming ของข้อความ ASK_MORE (ตอบกลับเพื่อถามข้อมูลที่ยังขาด)
 * คืน async iterable ของ token (string) เพื่อให้ route ส่งแบบ SSE ได้ — pattern เดียวกับ
 * streamRecommendationExplanation แต่ใช้สำหรับ flow ที่ profile ยังไม่ครบ
 *
 * ส่งประวัติบทสนทนา (history) + ข้อความล่าสุด (userMessage) + state (profile/missingFields)
 * เข้า LLM เพื่อให้ตอบแบบมีความจำและเป็นธรรมชาติเหมือนคนคุยต่อเนื่อง (ไม่ตอบซ้ำ ไม่ถามซ้ำ)
 */
export async function streamAssistantReply(
    input: AssistantReplyInput
): Promise<AsyncIterable<string>> {
    const model = createRecommendationChatModel("sales", {
        temperature: 0.6, // สูงกว่า explanation เพื่อให้สำนวนหลากหลาย ไม่ซ้ำเดิม
        streaming: true,
    });

    // สรุป state ปัจจุบันต่อท้าย system prompt (rebuild ทุก turn)
    const stateNote =
        `\n\n[Current state]\n` +
        `profile: ${JSON.stringify(input.profile)}\n` +
        `still missing: ${input.missingFields.join(", ") || "none"}\n` +
        `allowlisted recommendation presentation: ${JSON.stringify(input.recommendationContext ?? null)}`;

    const recentHistory = (input.history ?? []).slice(-HISTORY_LIMIT);

    const ragNote = input.ragContext
        ? `\n\n[บริบทที่เกี่ยวข้องจากบทสนทนาก่อนหน้า]\n${input.ragContext}`
        : "";

    const messages: BaseMessage[] = [
        new SystemMessage(
            ASSISTANT_REPLY_PROMPT +
                SALES_CONVERSATION_POLICY_PROMPT +
                ADAPTIVE_STYLE_GUIDE +
                stateNote +
                buildClarificationTargetNote(input.clarificationTarget) +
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
