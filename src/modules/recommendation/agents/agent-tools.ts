import { z } from "zod";
import { DynamicStructuredTool } from "@langchain/core/tools";
import { SupabaseVectorStore } from "@langchain/community/vectorstores/supabase";
import { OpenAIEmbeddings } from "@langchain/openai";
import { createClient } from "@/lib/supabase/server";
import { searchCars } from "@/modules/recommendation/car-search";
import type { RecommendationProfile } from "@/modules/recommendation/profile-types";
import type { CarCandidate } from "@/types/car";

// ข้อมูลรถแบบย่อ (ใช้ป้อนให้ agent อ่าน)
function slim(c: CarCandidate) {
    return {
        carId: c.carId,
        brand: c.brand,
        model: c.model,
        price: c.price,
        year: c.year,
        mileageKm: c.mileageKm,
        transmission: c.transmission,
        bodyType: c.bodyType,
        location: c.location,
    };
}

// สร้างตารางเปรียบเทียบ (deterministic) — เพราะ Car API มีแค่ /search ไม่มี detail endpoint
export function buildComparison(cars: CarCandidate[]): string {
    if (cars.length === 0) return "ไม่มีรถให้เปรียบเทียบ";
    const fmt = (n: number) => (n > 0 ? n.toLocaleString("th-TH") : "-");
    const lines = cars.map(
        (c, i) =>
            `${i + 1}. ${c.brand} ${c.model} | ราคา ${fmt(c.price)} | ปี ${c.year || "-"} | ` +
            `ไมล์ ${fmt(c.mileageKm)} กม. | ${c.transmission || "-"} | ${c.bodyType || "-"} | ${c.location || "-"}`
    );
    return lines.join("\n");
}

/**
 * สร้างชุด tools สำหรับ multi-agent advisor (Phase 7.1)
 * ผูกกับ context ปัจจุบัน (sessionId + candidates) ผ่าน factory → เป็น tool จริงที่ป้อนให้ AgentExecutor ก็ได้
 * ตอนนี้ orchestrator เรียกตรงผ่าน .invoke เพื่อคุม flow + ความเร็ว
 */
export function createAdvisorTools(ctx: {
    sessionId: string;
    profile: RecommendationProfile;
    candidates: CarCandidate[];
}) {
    const searchCarsTool = new DynamicStructuredTool({
        name: "search_cars",
        description: "ค้นหารถจาก Car API ตาม profile ของลูกค้า คืนรายการรถ (carId, ยี่ห้อ, รุ่น, ราคา, ปี, ไมล์, เกียร์, ประเภท)",
        schema: z.object({
            note: z.string().optional().describe("เหตุผลที่ค้น (optional)"),
        }),
        func: async () => {
            // ใช้ candidates ที่มีอยู่ ถ้ายังไม่มีค่อยค้นใหม่
            if (ctx.candidates.length > 0) {
                return JSON.stringify(ctx.candidates.map(slim));
            }
            const { candidates } = await searchCars({
                sessionId: ctx.sessionId,
                profile: ctx.profile,
                limit: 12,
            });
            ctx.candidates = candidates;
            return JSON.stringify(candidates.map(slim));
        },
    });

    const compareCarsTool = new DynamicStructuredTool({
        name: "compare_cars",
        description: "เปรียบเทียบรถที่ระบุ (ส่ง carId หลายคัน) คืนตารางสเปกเทียบกัน",
        schema: z.object({
            carIds: z.array(z.string()).describe("รายการ carId ที่จะเปรียบเทียบ"),
        }),
        func: async ({ carIds }) => {
            const subset = ctx.candidates.filter((c) => carIds.includes(c.carId));
            return buildComparison(subset.length > 0 ? subset : ctx.candidates);
        },
    });

    const ragTool = new DynamicStructuredTool({
        name: "lookup_knowledge",
        description: "ค้นความรู้ประกอบการแนะนำรถจากคลังเอกสาร (เช่น ข้อควรรู้/ข้อมูลทั่วไป) ด้วยคำค้น",
        schema: z.object({
            query: z.string().describe("คำค้นความรู้ เช่น 'ค่าบำรุงรักษา SUV', 'รถมือสองน่าเชื่อถือ'"),
        }),
        func: async ({ query }) => {
            try {
                const supabase = await createClient();
                const store = new SupabaseVectorStore(
                    new OpenAIEmbeddings({
                        model:
                            process.env.OPENAI_EMBEDDING_MODEL_NAME ||
                            "text-embedding-3-small",
                        dimensions: 1536,
                    }),
                    { client: supabase, tableName: "documents", queryName: "match_documents" }
                );
                const docs = await store.similaritySearch(query, 3);
                const text = docs.map((d) => d.pageContent).join("\n---\n");
                return text || "ไม่พบข้อมูลความรู้เพิ่มเติม";
            } catch (error) {
                console.error("ragTool error:", error);
                return "ไม่พบข้อมูลความรู้เพิ่มเติม";
            }
        },
    });

    return { searchCarsTool, compareCarsTool, ragTool };
}
