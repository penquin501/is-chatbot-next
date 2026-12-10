import { NextRequest } from "next/server";
import { getDatabase } from "@/lib/database";
import { INITIAL_RECOMMENDATION_PROFILE } from "@/modules/recommendation/profile-state";
import type { RecommendationProfile } from "@/modules/recommendation/profile-types";
import { searchCars } from "@/modules/recommendation/car-search";
import { AuthenticationRequiredError } from "@/lib/supabase/authenticated-user";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import { getOwnedSession } from "@/modules/recommendation/session-crud";
import { OwnedSessionNotFoundError } from "@/modules/recommendation/session-access-policy";

export const dynamic = "force-dynamic";
const pool = getDatabase();

async function getCurrentProfile(
    sessionId: string
): Promise<RecommendationProfile | null> {
    const client = await pool.connect();
    try {
        const result = await client.query<{
            current_profile: RecommendationProfile | null;
        }>(
            `SELECT current_profile FROM chat_recommendation_profiles WHERE session_id = $1 LIMIT 1`,
            [sessionId]
        );
        return result.rows[0]?.current_profile ?? null;
    } finally {
        client.release();
    }
}

/**
 * @deprecated Compatibility rollback route only.
 * The production UI now searches through the main chat route and consumes
 * server-side car-search/car-ranking SSE events.
 */
export async function POST(req: NextRequest) {
    try {
        const userId = await getServerAuthenticatedUserId();
        const body = await req.json();
        const rawSessionId = body?.sessionId;
        if (typeof rawSessionId !== "string" || rawSessionId.trim() === "") {
            return Response.json(
                { ok: false, error: "sessionId is required" },
                { status: 400 }
            );
        }
        const sessionId = rawSessionId.trim();
        await getOwnedSession(pool, sessionId, userId);

        // ใช้ profile สดที่ส่งมาจาก client (ข้อมูลที่ลูกค้าคุยจริง) ก่อน
        // ถ้าไม่ได้ส่งมา → fallback ไปโหลดจาก DB ตาม sessionId
        let stored = body?.profile as RecommendationProfile | undefined;
        if (!stored) {
            stored = (await getCurrentProfile(sessionId)) ?? undefined;
        }
        if (!stored) {
            return Response.json(
                { ok: false, error: "profile not found" },
                { status: 404 }
            );
        }

        // backfill default ให้ field ใหม่ (profile เก่าอาจไม่มี key)
        const profile: RecommendationProfile = {
            ...INITIAL_RECOMMENDATION_PROFILE,
            ...stored,
        };

        const { candidates, requestBody } = await searchCars({
            sessionId,
            profile,
            limit: typeof body?.limit === "number" ? body.limit : undefined,
            sortBy: typeof body?.sortBy === "string" ? body.sortBy : undefined,
        });

        // ส่ง requestBody + profile (ที่ใช้ค้นจริง) กลับด้วย
        // requestBody → client เก็บ localStorage ไว้ inspect; profile → client กรองฝั่งหน้าบ้านได้
        return Response.json({ ok: true, candidates, requestBody, profile });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) {
            return Response.json(
                { ok: false, error: "authentication required" },
                { status: 401 }
            );
        }
        if (error instanceof OwnedSessionNotFoundError) {
            return Response.json(
                { ok: false, error: "session not found" },
                { status: 404 }
            );
        }
        console.error("chat_rec_profile/cars POST error:", error);
        return Response.json(
            {
                ok: false,
                error: "failed to search cars",
                detail: error instanceof Error ? error.message : "unknown error",
            },
            { status: 500 }
        );
    }
}
