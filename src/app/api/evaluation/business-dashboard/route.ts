import { NextRequest } from "next/server";
import { getDatabase } from "@/lib/database";
import { AuthenticationRequiredError } from "@/lib/supabase/authenticated-user";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import { getBusinessDashboardMetrics } from "@/modules/recommendation/business-dashboard-metrics";

export const dynamic = "force-dynamic";

function parseDate(value: string | null, fallback: Date): Date {
    if (!value) return fallback;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error("invalid date");
    return date;
}

export async function GET(req: NextRequest) {
    try {
        await getServerAuthenticatedUserId();
        const url = new URL(req.url);
        const to = parseDate(url.searchParams.get("to"), new Date());
        const defaultFrom = new Date(to);
        defaultFrom.setUTCDate(defaultFrom.getUTCDate() - 30);
        const from = parseDate(url.searchParams.get("from"), defaultFrom);
        if (from >= to) {
            return Response.json({ ok: false, error: "from must be before to" }, { status: 400 });
        }

        const metrics = await getBusinessDashboardMetrics(getDatabase(), { from, to });
        return Response.json({ ok: true, metrics });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) {
            return Response.json({ ok: false, error: "authentication required" }, { status: 401 });
        }
        if (error instanceof Error && error.message === "invalid date") {
            return Response.json({ ok: false, error: "invalid date" }, { status: 400 });
        }
        console.error("business dashboard metrics error:", error);
        return Response.json({ ok: false, error: "failed to load business dashboard metrics" }, { status: 500 });
    }
}
