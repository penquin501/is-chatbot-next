import { NextRequest } from "next/server";
import { runAdvisorEvaluation } from "@/modules/recommendation/evaluation/run-advisor-evaluation";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET: รัน Advisor Evaluation (Phase 9.1)
 * เทียบ ranking: baseline (Car API) vs single-agent vs multi-agent ด้วย Precision/Recall/NDCG@K
 * เป็นเครื่องมือวิจัย (เรียกเองตอนต้องการวัดผล) — ต้องมี Car API (CAR_API_URL) รันอยู่
 *
 * query: ?cases=N จำกัดจำนวน test case (ประหยัดเวลา/ค่า LLM)
 */
export async function GET(req: NextRequest) {
    try {
        const casesParam = req.nextUrl.searchParams.get("cases");
        const limitCases = casesParam ? Number(casesParam) : undefined;
        const result = await runAdvisorEvaluation(
            Number.isFinite(limitCases) ? limitCases : undefined
        );
        return Response.json(result);
    } catch (error) {
        console.error("advisor evaluate GET error:", error);
        return Response.json(
            {
                ok: false,
                error: "advisor evaluation failed",
                detail: error instanceof Error ? error.message : "unknown error",
            },
            { status: 500 }
        );
    }
}
