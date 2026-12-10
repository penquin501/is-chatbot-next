import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { RETURNING_GREETING_PROMPT } from "@/lib/recommendation/returning-greeting-prompt";
import { createRecommendationChatModel } from "@/modules/recommendation/chat-model-factory";

/**
 * เวอร์ชัน streaming ของคำทักลูกค้าเก่า (Phase 4, Task 4.1)
 * พี่ปอนด์ทักกลับ + อ้างอิง summary เดิม + ถามว่าสนใจแบบเดิมหรือเริ่มใหม่
 * คืน async iterable ของ token (string) เพื่อให้ route ส่งแบบ SSE ได้
 */
export async function streamReturningGreeting(
    summary: string
): Promise<AsyncIterable<string>> {
    const model = createRecommendationChatModel("sales", {
        temperature: 0.7, // สูงหน่อยเพื่อให้คำทักหลากหลาย ไม่ซ้ำเดิม
        streaming: true,
    });

    const llmStream = await model.stream([
        new SystemMessage(RETURNING_GREETING_PROMPT),
        new HumanMessage(`previous requirements summary: ${summary}`),
    ]);

    async function* toText(): AsyncIterable<string> {
        for await (const chunk of llmStream) {
            const piece =
                typeof chunk.content === "string" ? chunk.content : "";
            if (piece) yield piece;
        }
    }

    return toText();
}
