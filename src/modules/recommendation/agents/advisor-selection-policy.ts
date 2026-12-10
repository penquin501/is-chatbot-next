import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";

import {
    ADVISOR_SELECTION_POLICY_PROMPT,
    ADVISOR_SELECTION_POLICY_VERSION,
} from "../../../lib/recommendation/advisor-selection-policy-prompt.ts";
import type {
    AdvisorRoutingState,
    AdvisorSpecialist,
} from "../../../schema/recommendation-profile.schema.ts";
import { createRecommendationChatModel } from "../chat-model-factory.ts";

export const ADVISOR_SPECIALISTS: AdvisorSpecialist[] = [
    "mechanic",
    "valuation",
    "document_risk",
    "usage",
];

const decisionSchema = z
    .object({
        action: z.enum(["none", "offer", "invoke"]),
        mode: z.enum(["single", "full_multi", "conditional_multi"]),
        specialists: z.array(
            z.enum(["mechanic", "valuation", "document_risk", "usage"])
        ),
        source: z.enum([
            "none",
            "explicit_user",
            "system_complexity",
            "offer_acceptance",
        ]),
        offerResponse: z.enum([
            "none",
            "accept",
            "decline",
            "not_answer",
        ]),
        reason: z.string(),
    })
    .strict();

export type AdvisorSelectionDecision = z.infer<typeof decisionSchema> & {
    promptVersion: string;
};

type AdvisorSelectionModel = {
    invoke(messages: Array<SystemMessage | HumanMessage>): Promise<{
        content: unknown;
    }>;
};

function uniqueSpecialists(
    specialists: AdvisorSpecialist[]
): AdvisorSpecialist[] {
    return ADVISOR_SPECIALISTS.filter((specialist) =>
        specialists.includes(specialist)
    );
}

function safeNone(reason: string): AdvisorSelectionDecision {
    return {
        action: "none",
        mode: "single",
        specialists: [],
        source: "none",
        offerResponse: "none",
        reason,
        promptVersion: ADVISOR_SELECTION_POLICY_VERSION,
    };
}

/** คำที่ชี้ว่าผู้ใช้ต้องการให้ผู้เชี่ยวชาญด้านไหนดูให้ — ใช้เลือกด้านเมื่อไม่ได้บอกขอบเขต */
const SPECIALIST_KEYWORDS: Array<{
    specialist: AdvisorSpecialist;
    pattern: RegExp;
}> = [
    {
        specialist: "mechanic",
        pattern:
            /(ช่าง|สภาพรถ|ตรวจสภาพ|เครื่องยนต์|เกียร์|ระบบไฟ|ช่วงล่าง|เบรก|อุบัติเหตุ|ชนมา|ซ่อม)/u,
    },
    {
        specialist: "valuation",
        pattern:
            /(ราคา|คุ้มค่า|คุ้มไหม|ต่อรอง|มูลค่า|ขายต่อ|แพงไป|ถูกไป|ตีราคา)/u,
    },
    {
        specialist: "document_risk",
        pattern:
            /(เอกสาร|ทะเบียน|เล่ม|โอน|ไฟแนนซ์|ความเสี่ยง|น้ำท่วม|เลขไมล์ย้อน|ประวัติรถ)/u,
    },
    {
        specialist: "usage",
        pattern:
            /(ใช้งาน|เดินทาง|ครอบครัว|บรรทุก|ประหยัดน้ำมัน|ในเมือง|ต่างจังหวัด|ขับ)/u,
    },
];

function decisionFor(
    specialists: AdvisorSpecialist[],
    reason: string
): AdvisorSelectionDecision {
    return {
        action: "invoke",
        mode:
            specialists.length === ADVISOR_SPECIALISTS.length
                ? "full_multi"
                : specialists.length === 1
                  ? "single"
                  : "conditional_multi",
        specialists,
        source: "explicit_user",
        offerResponse: "none",
        reason,
        promptVersion: ADVISOR_SELECTION_POLICY_VERSION,
    };
}

/**
 * ตรวจแบบตายตัวว่าผู้ใช้ขอคำแนะนำจากผู้เชี่ยวชาญหรือไม่ — ไม่ผ่านโมเดล
 *
 * เดิมบังคับว่าต้องมีคำบอกขอบเขต ("ทุกด้าน"/"รอบด้าน") ด้วยเท่านั้น ถ้าไม่มีจะตกไปให้
 * โมเดลตัดสิน ซึ่งวัดจริง 7 ส.ค. 2569 พบว่าโมเดล local ตอบกลับมาไม่ตรงรูปแบบทุกครั้ง
 * (`invalid_router_output`) ผลคือ "ฉันอยากได้คำแนะนำจากผู้เชี่ยวชาญ" ไม่เรียกผู้เชี่ยวชาญเลย
 * แล้วตกไปเข้าทาง refer_specialist ของตัวจำแนกเจตนา → บอทปฏิเสธและไล่ไปถามที่ร้าน
 * ทั้งที่ระบบมีฟีเจอร์นี้อยู่
 */
function explicitAdvisorRequest(
    message: string
): AdvisorSelectionDecision | null {
    const normalized = message
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();

    // ปฏิเสธชัดเจน → ห้ามเรียก
    if (
        /(ไม่ต้อง|ไม่เอา|ยังไม่|อย่า)(?:การ|ให้)?(?:ผู้เชี่ยวชาญ|วิเคราะห์|ที่ปรึกษา)/u.test(
            normalized
        )
    )
        return null;

    const asksForAnalysis =
        /(วิเคราะห์|ช่วยดู|ตรวจ|ประเมิน|ขอความเห็น|ขอคำแนะนำ|ผู้เชี่ยวชาญ)/u.test(
            normalized
        );
    const asksForCompleteScope =
        /(ครบทุกด้าน|ทุกด้าน|ครบทุกมุม|ทุกมุม|รอบด้าน|ทั้งหมด|ทุกเรื่อง|แบบครบถ้วน)/u.test(
            normalized
        );
    if (asksForAnalysis && asksForCompleteScope) {
        return decisionFor(
            [...ADVISOR_SPECIALISTS],
            "explicit_complete_overview"
        );
    }

    // ขอผู้เชี่ยวชาญ/ขอให้วิเคราะห์ตรงๆ โดยไม่บอกขอบเขต
    const mentionsAdvisor = /(ผู้เชี่ยวชาญ|ที่ปรึกษา)/u.test(normalized);
    const asksForCarAnalysis = /(วิเคราะห์|ประเมิน|ตรวจสภาพ)/u.test(
        normalized
    );
    if (!mentionsAdvisor && !asksForCarAnalysis) return null;

    const matched = SPECIALIST_KEYWORDS.filter(({ pattern }) =>
        pattern.test(normalized)
    ).map(({ specialist }) => specialist);

    // ไม่ได้ระบุด้านไหนเป็นพิเศษ → ให้ครบทุกด้าน เพราะผู้ใช้ขอความเห็นแบบกว้าง
    return matched.length > 0
        ? decisionFor(uniqueSpecialists(matched), "explicit_selected_domains")
        : decisionFor([...ADVISOR_SPECIALISTS], "explicit_advisor_request");
}

function parseJsonContent(content: unknown): unknown {
    if (typeof content !== "string") return null;
    const text = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

export function validateAdvisorSelectionDecision(params: {
    input: unknown;
    routingState: AdvisorRoutingState;
}): AdvisorSelectionDecision {
    const parsed = decisionSchema.safeParse(params.input);
    if (!parsed.success) return safeNone("invalid_router_output");

    const decision = parsed.data;
    const specialists = uniqueSpecialists(decision.specialists);
    const offerAlreadyResolved =
        params.routingState.offerStatus !== "not_offered";

    if (decision.action === "offer") {
        if (
            offerAlreadyResolved ||
            decision.source !== "system_complexity" ||
            specialists.length === 0
        ) {
            return safeNone("offer_not_allowed");
        }
        return {
            ...decision,
            mode: "conditional_multi",
            specialists,
            offerResponse: "none",
            promptVersion: ADVISOR_SELECTION_POLICY_VERSION,
        };
    }

    if (decision.action === "invoke") {
        const acceptedPendingOffer =
            decision.source === "offer_acceptance" &&
            params.routingState.offerStatus === "offered";
        const selected = acceptedPendingOffer
            ? uniqueSpecialists(params.routingState.offeredSpecialists)
            : specialists;
        if (
            selected.length === 0 ||
            (!acceptedPendingOffer && decision.source !== "explicit_user")
        ) {
            return safeNone("invoke_not_allowed");
        }
        return {
            ...decision,
            mode:
                selected.length === 1
                    ? "conditional_multi"
                    : selected.length === ADVISOR_SPECIALISTS.length
                      ? "full_multi"
                      : "conditional_multi",
            specialists: selected,
            offerResponse: acceptedPendingOffer ? "accept" : "none",
            promptVersion: ADVISOR_SELECTION_POLICY_VERSION,
        };
    }

    return {
        ...safeNone(decision.reason || "no_specialist_needed"),
        offerResponse: decision.offerResponse,
    };
}

export async function selectAdvisorPolicy(params: {
    message: string;
    lastAssistantMessage?: string;
    routingState: AdvisorRoutingState;
    dependencies?: { model?: AdvisorSelectionModel };
}): Promise<AdvisorSelectionDecision> {
    const explicitDecision = explicitAdvisorRequest(params.message);
    if (explicitDecision) return explicitDecision;

    try {
        const model =
            params.dependencies?.model ??
            createRecommendationChatModel("advisor", {
                temperature: 0,
                maxTokens: 220,
            });
        const response = await model.invoke([
            new SystemMessage(ADVISOR_SELECTION_POLICY_PROMPT),
            new HumanMessage(
                JSON.stringify({
                    userMessage: params.message,
                    previousAssistantMessage:
                        params.lastAssistantMessage ?? null,
                    advisorOfferState: params.routingState,
                })
            ),
        ]);
        return validateAdvisorSelectionDecision({
            input: parseJsonContent(response.content),
            routingState: params.routingState,
        });
    } catch (error) {
        console.error("selectAdvisorPolicy error:", error);
        return safeNone("router_error");
    }
}

export function applyAdvisorSelectionDecision(params: {
    state: AdvisorRoutingState;
    decision: AdvisorSelectionDecision;
    messageId: string;
    now: string;
}): AdvisorRoutingState {
    if (params.decision.action === "offer") {
        return {
            offerStatus: "offered",
            offeredSpecialists: params.decision.specialists,
            offeredAt: params.now,
            offerMessageId: params.messageId,
            resolvedAt: null,
        };
    }
    if (
        params.state.offerStatus === "offered" &&
        params.decision.offerResponse === "accept"
    ) {
        return {
            ...params.state,
            offerStatus: "accepted",
            resolvedAt: params.now,
        };
    }
    if (
        params.state.offerStatus === "offered" &&
        params.decision.offerResponse === "decline"
    ) {
        return {
            ...params.state,
            offerStatus: "declined",
            resolvedAt: params.now,
        };
    }
    if (
        params.state.offerStatus === "offered" &&
        params.decision.offerResponse === "not_answer"
    ) {
        return {
            ...params.state,
            offerStatus: "skipped",
            resolvedAt: params.now,
        };
    }
    return params.state;
}
