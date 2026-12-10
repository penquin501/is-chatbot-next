import { NextRequest } from "next/server";
import { getDatabase } from "@/lib/database";
import { AuthenticationRequiredError } from "@/lib/supabase/authenticated-user";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import { evidenceCsv, listDashboardEvidence } from "@/modules/recommendation/business-dashboard-evidence";

export const dynamic = "force-dynamic";

function dateParam(value: string | null, fallback: Date): Date {
    if (!value) return fallback;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error("invalid date");
    return date;
}

export async function GET(req: NextRequest) {
    try {
        await getServerAuthenticatedUserId();
        const url = new URL(req.url);
        const to = dateParam(url.searchParams.get("to"), new Date());
        const fromDefault = new Date(to);
        fromDefault.setUTCDate(fromDefault.getUTCDate() - 30);
        const from = dateParam(url.searchParams.get("from"), fromDefault);
        if (from >= to) return Response.json({ ok: false, error: "from must be before to" }, { status: 400 });
        const records = await listDashboardEvidence(getDatabase(), {
            from,
            to,
            eventType: url.searchParams.get("eventType") ?? undefined,
            vehicleId: url.searchParams.get("vehicleId") ?? undefined,
        });
        if (url.searchParams.get("format") === "csv") {
            return new Response(evidenceCsv(records), {
                headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=dashboard-evidence.csv" },
            });
        }
        return Response.json({ ok: true, queryVersion: "business-evidence-v1", period: { from: from.toISOString(), to: to.toISOString() }, recordCount: records.length, records });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) return Response.json({ ok: false, error: "authentication required" }, { status: 401 });
        if (error instanceof Error && error.message === "invalid date") return Response.json({ ok: false, error: "invalid date" }, { status: 400 });
        console.error("business dashboard evidence error:", error);
        return Response.json({ ok: false, error: "failed to load dashboard evidence" }, { status: 500 });
    }
}
