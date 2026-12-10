import { ChatOpenAI } from "@langchain/openai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import {
    EXPERTS,
    OPINION_INSTRUCTION,
    REBUTTAL_INSTRUCTION,
    MODERATOR_PROMPT,
    type ExpertId,
} from "@/modules/recommendation/agents/agent-personas";
import { createAdvisorTools } from "@/modules/recommendation/agents/agent-tools";
import { buildProfileSummary } from "@/modules/recommendation/profile-summary";
import type { RecommendationProfile } from "@/modules/recommendation/profile-types";
import type { CarCandidate } from "@/types/car";

const CONTEXT_CARS = 6; // จำกัดจำนวนรถที่ป้อนเข้า context

export type AdvisorEvent =
    | { type: "status"; message: string }
    | { type: "opinion"; expert: ExpertId; name: string; emoji: string; content: string }
    | { type: "rebuttal"; expert: ExpertId; name: string; emoji: string; content: string }
    | { type: "consensus"; content: string }
    | { type: "done" }
    | { type: "error"; error: string };

function textOf(content: unknown): string {
    return typeof content === "string" ? content.trim() : "";
}

/**
 * Multi-agent debate (Phase 7.3): ผู้เชี่ยวชาญ 4 คนเสนอความเห็น → ถกกัน → moderator สรุป
 * เป็น async generator yield event เพื่อให้ route ส่ง SSE แบบเป็นขั้น
 *
 * agentic: ใช้ tools (compare_cars / lookup_knowledge) สร้าง context ก่อนให้ผู้เชี่ยวชาญวิเคราะห์
 */
export async function* runAdvisorDebate(params: {
    sessionId: string;
    profile: RecommendationProfile;
    candidates: CarCandidate[];
}): AsyncGenerator<AdvisorEvent> {
    try {
        const candidates = params.candidates.slice(0, CONTEXT_CARS);
        if (candidates.length === 0) {
            yield { type: "error", error: "ไม่มีรถให้ผู้เชี่ยวชาญวิเคราะห์" };
            return;
        }

        const model = new ChatOpenAI({ model: "gpt-4o-mini", temperature: 0.4 });

        // ── สร้าง context ด้วย tools (agentic) ──
        yield { type: "status", message: "กำลังรวบรวมข้อมูลรถ..." };
        const tools = createAdvisorTools({ ...params, candidates });
        const comparison = await tools.compareCarsTool.invoke({
            carIds: candidates.map((c) => c.carId),
        });
        const knowledge = await tools.ragTool.invoke({
            query: `${params.profile.preferredBodyTypes.join(" ")} รถมือสอง น่าเชื่อถือ ค่าบำรุงรักษา ความคุ้มค่า`,
        });

        const contextText =
            `ความต้องการลูกค้า: ${buildProfileSummary(params.profile) || "ยังไม่ระบุชัด"}\n\n` +
            `รถ candidate:\n${comparison}\n\n` +
            `ความรู้ประกอบ:\n${knowledge}`;

        // ── Round 1: ความเห็นผู้เชี่ยวชาญ (parallel) ──
        yield { type: "status", message: "ผู้เชี่ยวชาญกำลังวิเคราะห์..." };
        const opinions = await Promise.all(
            EXPERTS.map(async (ex) => {
                const res = await model.invoke([
                    new SystemMessage(`${ex.system}\n${OPINION_INSTRUCTION}`),
                    new HumanMessage(contextText),
                ]);
                return { ...ex, content: textOf(res.content) };
            })
        );
        for (const o of opinions) {
            yield { type: "opinion", expert: o.id, name: o.name, emoji: o.emoji, content: o.content };
        }

        // ── Round 2: ถกเถียง (parallel, เห็นความเห็นเพื่อน) ──
        yield { type: "status", message: "กำลังถกเถียงเพื่อหาข้อสรุป..." };
        const rebuttals = await Promise.all(
            EXPERTS.map(async (ex) => {
                const others = opinions
                    .filter((o) => o.id !== ex.id)
                    .map((o) => `${o.name}: ${o.content}`)
                    .join("\n");
                const res = await model.invoke([
                    new SystemMessage(`${ex.system}\n${REBUTTAL_INSTRUCTION}`),
                    new HumanMessage(`บริบท:\n${contextText}\n\nความเห็นเพื่อนร่วมทีม:\n${others}`),
                ]);
                return { ...ex, content: textOf(res.content) };
            })
        );
        for (const r of rebuttals) {
            yield { type: "rebuttal", expert: r.id, name: r.name, emoji: r.emoji, content: r.content };
        }

        // ── Moderator: สรุป consensus ──
        yield { type: "status", message: "พี่ปอนด์กำลังสรุป..." };
        const debateText = [...opinions, ...rebuttals]
            .map((x) => `${x.name}: ${x.content}`)
            .join("\n");
        const moderator = await model.invoke([
            new SystemMessage(MODERATOR_PROMPT),
            new HumanMessage(`บริบท:\n${contextText}\n\nความเห็นและการถกเถียง:\n${debateText}`),
        ]);
        yield { type: "consensus", content: textOf(moderator.content) };

        yield { type: "done" };
    } catch (error) {
        console.error("runAdvisorDebate error:", error);
        yield {
            type: "error",
            error: error instanceof Error ? error.message : "advisor failed",
        };
    }
}
