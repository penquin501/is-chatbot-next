import { NextRequest } from "next/server";
import { getDatabase } from "@/lib/database";
import { AuthenticationRequiredError } from "@/lib/supabase/authenticated-user";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import { aggregateDemandByModel } from "@/modules/recommendation/research-evidence-collector";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    try {
        await getServerAuthenticatedUserId();
        const url = new URL(req.url);
        const to = new Date(url.searchParams.get("to") ?? Date.now());
        const from = new Date(url.searchParams.get("from") ?? to);
        if (!url.searchParams.has("from")) from.setUTCDate(from.getUTCDate() - 30);
        if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) return Response.json({ ok: false, error: "invalid period" }, { status: 400 });
        return Response.json({ ok: true, period: { from: from.toISOString(), to: to.toISOString() }, demand: await aggregateDemandByModel(getDatabase(), { from, to }) });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) return Response.json({ ok: false, error: "authentication required" }, { status: 401 });
        console.error("business demand aggregation error:", error);
        return Response.json({ ok: false, error: "failed to aggregate demand" }, { status: 500 });
    }
}
