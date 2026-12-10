import { NextRequest, NextResponse } from "next/server";

import { getDatabase } from "@/lib/database";
import { AuthenticationRequiredError } from "@/lib/supabase/authenticated-user";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import {
    createOwnedSession,
    deleteOwnedSession,
    getOwnedSession,
    InvalidSessionTitleError,
    listOwnedSessions,
    updateOwnedSessionTitle,
} from "@/modules/recommendation/session-crud";
import { OwnedSessionNotFoundError } from "@/modules/recommendation/session-access-policy";

export const dynamic = "force-dynamic";

const pool = getDatabase();

function handleRouteError(error: unknown, operation: string): NextResponse {
    if (error instanceof AuthenticationRequiredError) {
        return NextResponse.json(
            { error: "Authentication required" },
            { status: 401 }
        );
    }
    if (error instanceof OwnedSessionNotFoundError) {
        return NextResponse.json(
            { error: "Session not found" },
            { status: 404 }
        );
    }
    if (error instanceof InvalidSessionTitleError) {
        return NextResponse.json(
            { error: error.message },
            { status: 400 }
        );
    }

    console.error(`Error ${operation} chat session:`, error);
    return NextResponse.json(
        { error: `Failed to ${operation} chat session` },
        { status: 500 }
    );
}

export async function GET(req: NextRequest) {
    try {
        const userId = await getServerAuthenticatedUserId();
        const sessionId = new URL(req.url).searchParams.get("sessionId");

        if (sessionId) {
            const session = await getOwnedSession(pool, sessionId, userId);
            return NextResponse.json({ session });
        }

        const sessions = await listOwnedSessions(pool, userId);
        return NextResponse.json({ sessions });
    } catch (error) {
        return handleRouteError(error, "fetch");
    }
}

export async function POST(req: NextRequest) {
    try {
        const userId = await getServerAuthenticatedUserId();
        const body = await req.json();
        const session = await createOwnedSession(pool, userId, body?.title);

        return NextResponse.json({ session });
    } catch (error) {
        return handleRouteError(error, "create");
    }
}

export async function PUT(req: NextRequest) {
    try {
        const userId = await getServerAuthenticatedUserId();
        const body = await req.json();
        const sessionId = body?.sessionId;
        const title = body?.title;

        if (typeof sessionId !== "string" || sessionId.trim() === "") {
            return NextResponse.json(
                { error: "Session ID is required" },
                { status: 400 }
            );
        }

        const session = await updateOwnedSessionTitle(pool, {
            sessionId,
            userId,
            title,
        });
        return NextResponse.json({ session });
    } catch (error) {
        return handleRouteError(error, "update");
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const userId = await getServerAuthenticatedUserId();
        const sessionId = new URL(req.url).searchParams.get("sessionId");

        if (!sessionId) {
            return NextResponse.json(
                { error: "Session ID is required" },
                { status: 400 }
            );
        }

        await deleteOwnedSession(pool, { sessionId, userId });
        return NextResponse.json({
            message: "Session deleted successfully",
            sessionId,
        });
    } catch (error) {
        return handleRouteError(error, "delete");
    }
}
