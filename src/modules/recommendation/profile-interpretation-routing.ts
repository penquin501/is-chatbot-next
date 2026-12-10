import type { ValidatedProfileExtraction } from "./profile-extraction-result.schema.ts";
import type { TemporaryScenarioIntent } from "./temporary-scenario.ts";

export type ProfileInterpretationRouting = {
    scenarioIntent: TemporaryScenarioIntent;
    clarificationMessage: string | null;
};

const CLARIFICATION_MESSAGES: Record<
    NonNullable<ValidatedProfileExtraction["clarification"]>["topic"],
    string
> = {
    budget: "ต้องการปรับงบเป็นเท่าไร?",
    mileage: "ต้องการกำหนดเลขไมล์ไว้ไม่เกินเท่าไร?",
    year: "ต้องการรถช่วงปีไหนเป็นพิเศษ?",
    transmission: "ต้องการเกียร์อัตโนมัติหรือเกียร์ธรรมดา?",
    brand: "ต้องการให้เน้นรถยี่ห้อใด?",
    body_type: "ต้องการรถประเภทใดเป็นพิเศษ?",
    scenario_action:
        "ต้องการใช้เงื่อนไขที่ลองดูทั้งหมด หรือเลือกใช้เพียงบางส่วน?",
    other: "ต้องการให้ปรับส่วนไหนจากข้อมูลเดิม?",
};

export function resolveProfileInterpretationRouting(params: {
    proposal: ValidatedProfileExtraction;
    hasActiveScenario: boolean;
}): ProfileInterpretationRouting {
    if (params.proposal.clarification) {
        return {
            scenarioIntent: "clarify_partial",
            clarificationMessage:
                CLARIFICATION_MESSAGES[params.proposal.clarification.topic],
        };
    }

    const intent = params.proposal.scenarioIntent;
    const requiresActiveScenario =
        intent === "accept_all" ||
        intent === "accept_partial" ||
        intent === "discard" ||
        intent === "clarify_partial";

    if (requiresActiveScenario && !params.hasActiveScenario) {
        return {
            scenarioIntent: "none",
            clarificationMessage: null,
        };
    }

    if (intent === "clarify_partial") {
        return {
            scenarioIntent: intent,
            clarificationMessage:
                CLARIFICATION_MESSAGES.scenario_action,
        };
    }

    return {
        scenarioIntent: intent,
        clarificationMessage: null,
    };
}
