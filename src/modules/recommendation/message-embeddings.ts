import { SupabaseVectorStore } from "@langchain/community/vectorstores/supabase";
import { OpenAIEmbeddings } from "@langchain/openai";
import { createClient } from "@/lib/supabase/server";

const TABLE_NAME = "message_embeddings";
const QUERY_NAME = "match_message_embeddings";

// ต้องรัน src/modules/recommendation/message-embeddings.sql บน Supabase ก่อนใช้งาน

async function getVectorStore() {
    const embeddings = new OpenAIEmbeddings({
        model: process.env.OPENAI_EMBEDDING_MODEL_NAME || "text-embedding-3-small",
        dimensions: 1536,
    });

    const supabase = await createClient();

    return new SupabaseVectorStore(embeddings, {
        client: supabase,
        tableName: TABLE_NAME,
        queryName: QUERY_NAME,
    });
}

/**
 * Embed ข้อความ 1 turn (user + assistant) แล้วเก็บลง pgvector (Task 5.1)
 * metadata: { sessionId, role, createdAt } ไว้กรอง/วิเคราะห์/ทำ RAG
 *
 * ออกแบบให้ "ไม่ทำให้ flow หลักล้ม" — error จะถูก log แต่ไม่ throw ออกไป
 * (เรียกแบบ fire-and-forget หลังบันทึก chat_messages)
 */
export async function embedConversationTurn(params: {
    sessionId: string;
    cycleId: string;
    userMessage: string;
    assistantMessage: string;
}): Promise<void> {
    try {
        const store = await getVectorStore();
        const createdAt = new Date().toISOString();

        const docs = [
            {
                pageContent: params.userMessage,
                metadata: {
                    sessionId: params.sessionId,
                    cycleId: params.cycleId,
                    role: "user",
                    createdAt,
                },
            },
            {
                pageContent: params.assistantMessage,
                metadata: {
                    sessionId: params.sessionId,
                    cycleId: params.cycleId,
                    role: "assistant",
                    createdAt,
                },
            },
        ].filter((d) => d.pageContent && d.pageContent.trim() !== "");

        if (docs.length > 0) {
            await store.addDocuments(docs);
        }
    } catch (error) {
        console.error("embedConversationTurn error:", error);
    }
}

/**
 * RAG: ดึงข้อความที่คล้ายกับ query (Task 5.3 — ใช้เป็น context ให้ bot)
 * options.filter: กรอง metadata เช่น { sessionId } เพื่อค้นเฉพาะใน session เดียวกัน
 * คืน array ของ { content, metadata, score }
 */
export async function searchSimilarMessages(
    query: string,
    options: { k?: number; filter?: Record<string, unknown> } = {}
): Promise<Array<{ content: string; metadata: Record<string, unknown>; score: number }>> {
    try {
        const store = await getVectorStore();
        const results = await store.similaritySearchWithScore(
            query,
            options.k ?? 4,
            options.filter
        );

        return results.map(([doc, score]) => ({
            content: doc.pageContent,
            metadata: doc.metadata as Record<string, unknown>,
            score,
        }));
    } catch (error) {
        console.error("searchSimilarMessages error:", error);
        return [];
    }
}
