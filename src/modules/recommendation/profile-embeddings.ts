import { SupabaseVectorStore } from "@langchain/community/vectorstores/supabase";
import { OpenAIEmbeddings } from "@langchain/openai";
import { createClient } from "@/lib/supabase/server";
import { buildProfileSummary } from "@/modules/recommendation/profile-summary";
import type { RecommendationProfile } from "@/modules/recommendation/profile-types";

const TABLE_NAME = "profile_embeddings";
const QUERY_NAME = "match_profile_embeddings";

// ต้องรัน src/modules/recommendation/profile-embeddings.sql บน Supabase ก่อนใช้งาน

function getEmbeddings() {
    return new OpenAIEmbeddings({
        model: process.env.OPENAI_EMBEDDING_MODEL_NAME || "text-embedding-3-small",
        dimensions: 1536,
    });
}

/**
 * Embed profile ต่อ session (Task 5.2) — เก็บ "per session" (upsert: ลบของเดิมก่อนเพิ่มใหม่)
 * content = สรุป profile ภาษาไทย, metadata = { sessionId, userId, profile, createdAt }
 * เรียกตอน READY (หลังบันทึก summary) — error-safe ไม่ทำ flow ล้ม
 */
export async function embedProfile(params: {
    sessionId: string;
    userId: string;
    profile: RecommendationProfile;
}): Promise<void> {
    try {
        const summary = buildProfileSummary(params.profile);
        if (!summary) return; // ไม่มีอะไรให้ embed

        const supabase = await createClient();

        // ลบ embedding เดิมของ session นี้ก่อน (per-session ให้เหลือเวอร์ชันล่าสุด)
        await supabase
            .from(TABLE_NAME)
            .delete()
            .eq("metadata->>sessionId", params.sessionId);

        const store = new SupabaseVectorStore(getEmbeddings(), {
            client: supabase,
            tableName: TABLE_NAME,
            queryName: QUERY_NAME,
        });

        await store.addDocuments([
            {
                pageContent: summary,
                metadata: {
                    sessionId: params.sessionId,
                    userId: params.userId,
                    profile: params.profile,
                    createdAt: new Date().toISOString(),
                },
            },
        ]);
    } catch (error) {
        console.error("embedProfile error:", error);
    }
}

/**
 * หา session ที่มี profile คล้ายกัน (สำหรับ analytics/recommendation — Task 5.2)
 * คืน array ของ { content, metadata, score }
 */
export async function searchSimilarProfiles(
    query: string,
    options: { k?: number } = {}
): Promise<Array<{ content: string; metadata: Record<string, unknown>; score: number }>> {
    try {
        const supabase = await createClient();
        const store = new SupabaseVectorStore(getEmbeddings(), {
            client: supabase,
            tableName: TABLE_NAME,
            queryName: QUERY_NAME,
        });

        const results = await store.similaritySearchWithScore(
            query,
            options.k ?? 4
        );
        return results.map(([doc, score]) => ({
            content: doc.pageContent,
            metadata: doc.metadata as Record<string, unknown>,
            score,
        }));
    } catch (error) {
        console.error("searchSimilarProfiles error:", error);
        return [];
    }
}
