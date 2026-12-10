import { NextRequest } from "next/server";
import { z } from "zod";

import { getDatabase } from "@/lib/database";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import { streamReturningGreeting } from "@/modules/recommendation/returning-greeting-generator";
import { enterModelRunContext } from "@/modules/recommendation/model-run-context";
import { getOwnedSession } from "@/modules/recommendation/session-crud";

export const dynamic = "force-dynamic";
const pool = getDatabase();

const requestSchema = z
    .object({
        sessionId: z.string().uuid(),
        summary: z.string().trim().min(1).max(5000),
    })
    .strict();

// POST: stream คำทักลูกค้าเก่า (พี่ปอนด์) จาก summary เดิม — SSE text-delta
export async function POST(req: NextRequest) {
    try {
        const parsed = requestSchema.safeParse(await req.json());
        if (!parsed.success) {
            return Response.json(
                { ok: false, error: "invalid greeting request" },
                { status: 400 }
            );
        }
        const userId = await getServerAuthenticatedUserId();
        await getOwnedSession(pool, parsed.data.sessionId, userId);
        enterModelRunContext({ sessionId: parsed.data.sessionId });
        const summary = parsed.data.summary;

        const encoder = new TextEncoder();
        const stream = new ReadableStream({
            async start(controller) {
                const send = (obj: unknown) =>
                    controller.enqueue(
                        encoder.encode(`data: ${JSON.stringify(obj)}\n\n`)
                    );
                try {
                    const greetingStream = await streamReturningGreeting(summary);
                    for await (const piece of greetingStream) {
                        send({ type: "text-delta", delta: piece });
                    }
                    send({ type: "done" });
                } catch (streamError) {
                    console.error("greeting stream error:", streamError);
                    send({
                        type: "error",
                        error:
                            streamError instanceof Error
                                ? streamError.message
                                : "stream error",
                    });
                } finally {
                    controller.close();
                }
            },
        });

        return new Response(stream, {
            headers: {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
            },
        });
    } catch (error) {
        console.error("greeting POST error:", error);
        return Response.json(
            { ok: false, error: "internal server error" },
            { status: 500 }
        );
    }
}
