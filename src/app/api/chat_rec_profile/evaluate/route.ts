import { runEvaluation } from "@/modules/recommendation/evaluation/run-evaluation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET: รัน evaluation (Phase 6) — เทียบระบบ vs baseline ด้วย Precision/Recall/NDCG@K
 * เป็นเครื่องมือวิจัย (เรียกเองตอนต้องการวัดผล) — ไม่ใช่ production endpoint
 * ต้องมี Car API (CAR_API_URL) รันอยู่
 */
export async function GET() {
    try {
        const result = await runEvaluation();
        return Response.json(result);
    } catch (error) {
        console.error("evaluate GET error:", error);
        return Response.json(
            {
                ok: false,
                error: "evaluation failed",
                detail: error instanceof Error ? error.message : "unknown error",
            },
            { status: 500 }
        );
    }
}
