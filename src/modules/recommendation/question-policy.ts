import {
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
    type QuestionStatus,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";

export const QUESTION_POLICY_VERSION = "wp1a-question-1";
export const FEEDBACK_REASON_QUESTION_KEY = "feedback_reason";

export type QuestionPlan = {
    profile: CompleteRecommendationProfile;
    askableMissingFields: string[];
    questionKey: string | null;
    deterministicQuestion: string | null;
};

function statusAllowsQuestion(status: QuestionStatus | undefined): boolean {
    return status === undefined || status === "not_asked";
}

function answeredByProfile(
    field: string,
    profile: CompleteRecommendationProfile
): boolean {
    if (field === "budget")
        return profile.budgetMin !== null || profile.budgetMax !== null;
    if (field === "preference")
        return (
            profile.preferredBrands.length > 0 ||
            profile.preferredBodyTypes.length > 0
        );
    if (field === "year")
        return profile.yearMin !== null || profile.yearMax !== null;
    if (field === "transmission") return profile.transmission !== null;
    if (field === "mileage") return profile.maxMileage !== null;
    return false;
}

function isTerseNegativeFeedback(message: string): boolean {
    const normalized = message.trim().replace(/\s+/g, " ");
    const negative =
        /(ไม่ชอบ|ไม่เอา|ยังไม่ตรงใจ|ยังไม่ค่อยตรงใจ|ไม่ค่อยตรงใจ)/i.test(
            normalized
        );
    const containsReason =
        /(เพราะ|ราคา|แพง|ถูก|ทรง|รูป|ใช้งาน|เกียร์|ยี่ห้อ|รุ่น|สี|เลขไมล์|ปีรถ)/i.test(
            normalized.replace(/^รถ\s*/i, "")
        );
    return negative && !containsReason;
}

export function planNextQuestion(params: {
    profile: RecommendationProfile;
    missingFields: string[];
    conversationAction: "provide_info" | "search_now" | "skip" | "no_change";
    userMessage: string;
}): QuestionPlan {
    let profile = adaptRecommendationProfile(params.profile);
    const questionState = { ...profile.activeCycle.questionState };

    Object.keys(questionState).forEach((key) => {
        if (
            questionState[key] === "asked" &&
            answeredByProfile(key, profile)
        ) {
            questionState[key] = "answered";
        }
    });

    if (
        params.conversationAction !== "search_now" &&
        isTerseNegativeFeedback(params.userMessage) &&
        statusAllowsQuestion(questionState[FEEDBACK_REASON_QUESTION_KEY])
    ) {
        questionState[FEEDBACK_REASON_QUESTION_KEY] = "asked";
        profile = {
            ...profile,
            activeCycle: {
                ...profile.activeCycle,
                questionState,
            },
        };
        return {
            profile,
            askableMissingFields: [],
            questionKey: FEEDBACK_REASON_QUESTION_KEY,
            deterministicQuestion:
                "ขอบคุณที่บอกครับ ถ้าสะดวก อยากให้ช่วยบอกสั้น ๆ ว่าไม่ตรงใจเรื่องราคา รูปทรง หรือการใช้งานด้านไหนครับ? ถ้ายังไม่แน่ใจ ผมจะพิจารณาจากข้อมูลที่มีต่อให้ครับ",
        };
    }

    if (params.conversationAction === "search_now") {
        return {
            profile: {
                ...profile,
                activeCycle: { ...profile.activeCycle, questionState },
            },
            askableMissingFields: [],
            questionKey: null,
            deterministicQuestion: null,
        };
    }

    const questionKey =
        params.missingFields.find((field) =>
            statusAllowsQuestion(questionState[field])
        ) ?? null;
    if (questionKey) questionState[questionKey] = "asked";

    return {
        profile: {
            ...profile,
            activeCycle: { ...profile.activeCycle, questionState },
        },
        askableMissingFields: questionKey ? [questionKey] : [],
        questionKey,
        deterministicQuestion: null,
    };
}
