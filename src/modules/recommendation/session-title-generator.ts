import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { Pool } from "pg";

import {
    createRecommendationChatModel,
    type RecommendationChatModel,
} from "./chat-model-factory.ts";
import { updateOwnedSessionTitleFromAi } from "./session-crud.ts";

const MAX_SESSION_TITLE_LENGTH = 60;

const SESSION_TITLE_PROMPT = `
คุณมีหน้าที่ตั้งชื่อบทสนทนาสำหรับระบบแนะนำรถมือสองจากสรุปความต้องการที่ผ่านการตรวจสอบแล้ว

กติกา:
- ตอบเฉพาะชื่อบทสนทนาหนึ่งบรรทัด ห้ามอธิบายเพิ่ม
- ใช้เฉพาะข้อมูลที่อยู่ในสรุป ห้ามเติมข้อมูลใหม่
- ทำให้ผู้ใช้อ่านแล้วรู้ทันทีว่ากำลังหารถแบบใด
- ใช้ภาษาไทยแบบกระชับ ไม่ใช้คำลงท้ายระบุเพศ
- ไม่เกิน 60 ตัวอักษร

ตัวอย่างรูปแบบ: Honda รถเก๋ง ปี 2019+ งบ 7 แสน
`.trim();

type TitleModel = Pick<RecommendationChatModel, "invoke">;

function normalizeGeneratedTitle(content: unknown): string | null {
    if (typeof content !== "string") return null;

    const firstLine = content
        .split(/\r?\n/, 1)[0]
        .trim()
        .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
        .replace(/\s+/g, " ")
        .trim();
    if (!firstLine) return null;

    const limited = firstLine.slice(0, MAX_SESSION_TITLE_LENGTH).trim();
    return limited || null;
}

export async function generateSessionTitle(
    summary: string,
    dependencies: { model?: TitleModel } = {}
): Promise<string | null> {
    const normalizedSummary = summary.trim();
    if (!normalizedSummary) return null;

    const model =
        dependencies.model ??
        createRecommendationChatModel("profile", {
            temperature: 0,
            maxTokens: 40,
            timeoutMs: 10_000,
        });
    const response = await model.invoke([
        new SystemMessage(SESSION_TITLE_PROMPT),
        new HumanMessage(`สรุปความต้องการ: ${normalizedSummary}`),
    ]);

    return normalizeGeneratedTitle(response.content);
}

export async function updateReadySessionTitle(params: {
    pool: Pick<Pool, "connect">;
    sessionId: string;
    userId: string;
    summary: string;
    model?: TitleModel;
}): Promise<string | null> {
    try {
        const title = await generateSessionTitle(params.summary, {
            model: params.model,
        });
        if (!title) return null;

        const updated = await updateOwnedSessionTitleFromAi(params.pool, {
            sessionId: params.sessionId,
            userId: params.userId,
            title,
        });
        return updated?.title ?? null;
    } catch (error) {
        console.error("recommendation session title update error:", error);
        return null;
    }
}
