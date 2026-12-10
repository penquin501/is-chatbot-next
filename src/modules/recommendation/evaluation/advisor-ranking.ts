import { ChatOpenAI } from "@langchain/openai";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import {
    EXPERTS,
    OPINION_INSTRUCTION,
    REBUTTAL_INSTRUCTION,
} from "@/modules/recommendation/agents/agent-personas";
import { buildProfileSummary } from "@/modules/recommendation/profile-summary";
import type { RecommendationProfile } from "@/modules/recommendation/profile-types";
import type { CarCandidate } from "@/types/car";

/**
 * Phase 9.1 — ranking ของ advisor (single-agent vs multi-agent)
 *
 * ทั้งสองฝั่งรับ candidate ชุดเดียวกัน แล้ว output "ลำดับรถที่แนะนำ" (carId เรียง best→worst)
 * เพื่อให้วัด ranking quality ด้วย metric เดียวกับ Phase 6 (Precision/Recall/NDCG)
 * — เทียบกับ baseline = ลำดับดิบจาก Car API (ไม่ re-rank)
 */

function textOf(content: unknown): string {
    return typeof content === "string" ? content.trim() : "";
}

/** ตารางรถสั้นๆ ป้อนเข้า prompt (อ้างถึงด้วย carId) */
function candidatesTable(candidates: CarCandidate[]): string {
    return candidates
        .map(
            (c) =>
                `- ${c.carId} | ${c.brand} ${c.model} ปี ${c.year} | ${c.price.toLocaleString()} บาท | ${c.mileageKm.toLocaleString()} กม. | ${c.bodyType} | ${c.transmission}`
        )
        .join("\n");
}

const RANK_INSTRUCTION = `
หน้าที่: จัดอันดับรถทุกคันใน candidate จาก "เหมาะกับลูกค้าที่สุด" ไป "เหมาะน้อยที่สุด"
ตอบเป็น JSON array ของ carId เท่านั้น (เรียงดีสุดก่อน) เช่น ["c3","c1","c2"]
ต้องมี carId ครบทุกคันที่ให้มา ห้ามแต่งเพิ่ม ห้ามมีข้อความอื่นนอก JSON
`.trim();

/**
 * แปลงคำตอบ LLM → ลำดับ CarCandidate เต็มชุด
 * - เก็บเฉพาะ carId ที่มีจริง (dedupe)
 * - ต่อท้ายด้วยคันที่ LLM ลืม (ตามลำดับเดิม) เพื่อให้เป็น permutation ครบชุด
 */
function parseRanking(raw: string, candidates: CarCandidate[]): CarCandidate[] {
    const byId = new Map(candidates.map((c) => [c.carId, c]));
    const ordered: CarCandidate[] = [];
    const seen = new Set<string>();

    const match = raw.match(/\[[\s\S]*\]/);
    if (match) {
        try {
            const ids = JSON.parse(match[0]);
            if (Array.isArray(ids)) {
                for (const id of ids) {
                    const key = String(id);
                    const car = byId.get(key);
                    if (car && !seen.has(key)) {
                        ordered.push(car);
                        seen.add(key);
                    }
                }
            }
        } catch {
            // JSON พัง → ปล่อยให้ fallback ด้านล่างเติมตามลำดับเดิม
        }
    }

    // เติมคันที่หายไปตามลำดับเดิม (กันกรณี LLM ตอบไม่ครบ/พัง)
    for (const c of candidates) {
        if (!seen.has(c.carId)) ordered.push(c);
    }
    return ordered;
}

function model() {
    return new ChatOpenAI({ model: "gpt-4o-mini", temperature: 0 });
}

const SINGLE_AGENT_SYSTEM =
    'คุณคือ "พี่ปอนด์" ที่ปรึกษาการขายรถมือสอง พิจารณารถทุกคันแบบรอบด้าน (งบ ความคุ้มค่า ความน่าเชื่อถือ การใช้งาน) แล้วจัดอันดับให้ลูกค้า';

/**
 * Single-agent ranking — LLM ตัวเดียวจัดอันดับ (เป็นตัวแทน "ระบบเดิม")
 */
export async function rankBySingleAgent(
    profile: RecommendationProfile,
    candidates: CarCandidate[]
): Promise<CarCandidate[]> {
    if (candidates.length === 0) return [];
    const context =
        `ความต้องการลูกค้า: ${buildProfileSummary(profile) || "ยังไม่ระบุชัด"}\n\n` +
        `รถ candidate:\n${candidatesTable(candidates)}`;
    const res = await model().invoke([
        new SystemMessage(`${SINGLE_AGENT_SYSTEM}\n${RANK_INSTRUCTION}`),
        new HumanMessage(context),
    ]);
    return parseRanking(textOf(res.content), candidates);
}

const RANK_MODERATOR_SYSTEM =
    'คุณคือ "พี่ปอนด์" หัวหน้าทีม สรุปจากการถกของผู้เชี่ยวชาญ 4 ท่าน แล้วจัดอันดับรถให้ลูกค้า';

/**
 * Multi-agent ranking — ผู้เชี่ยวชาญ 4 คนเสนอความเห็น → ถกกัน → moderator จัดอันดับ
 * (mirror flow ของ debate-orchestrator แต่ output เป็น ranked carId แทน prose)
 */
export async function rankByMultiAgent(
    profile: RecommendationProfile,
    candidates: CarCandidate[]
): Promise<CarCandidate[]> {
    if (candidates.length === 0) return [];
    const m = model();
    const context =
        `ความต้องการลูกค้า: ${buildProfileSummary(profile) || "ยังไม่ระบุชัด"}\n\n` +
        `รถ candidate:\n${candidatesTable(candidates)}`;

    // Round 1: ความเห็นผู้เชี่ยวชาญ (parallel)
    const opinions = await Promise.all(
        EXPERTS.map(async (ex) => {
            const res = await m.invoke([
                new SystemMessage(`${ex.system}\n${OPINION_INSTRUCTION}`),
                new HumanMessage(context),
            ]);
            return { ...ex, content: textOf(res.content) };
        })
    );

    // Round 2: ถกเถียง (parallel, เห็นความเห็นเพื่อน)
    const rebuttals = await Promise.all(
        EXPERTS.map(async (ex) => {
            const others = opinions
                .filter((o) => o.id !== ex.id)
                .map((o) => `${o.name}: ${o.content}`)
                .join("\n");
            const res = await m.invoke([
                new SystemMessage(`${ex.system}\n${REBUTTAL_INSTRUCTION}`),
                new HumanMessage(`บริบท:\n${context}\n\nความเห็นเพื่อนร่วมทีม:\n${others}`),
            ]);
            return { ...ex, content: textOf(res.content) };
        })
    );

    // Moderator: จัดอันดับจากการถก
    const debateText = [...opinions, ...rebuttals]
        .map((x) => `${x.name}: ${x.content}`)
        .join("\n");
    const res = await m.invoke([
        new SystemMessage(`${RANK_MODERATOR_SYSTEM}\n${RANK_INSTRUCTION}`),
        new HumanMessage(
            `บริบท:\n${context}\n\nความเห็นและการถกเถียง:\n${debateText}`
        ),
    ]);
    return parseRanking(textOf(res.content), candidates);
}
