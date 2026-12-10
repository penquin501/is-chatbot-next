import { HumanMessage, SystemMessage } from "@langchain/core/messages";

import {
    createRecommendationChatModel,
    type RecommendationChatModel,
} from "../chat-model-factory.ts";
import {
    bookingIntentProposalSchema,
    type BookingIntentProposal,
} from "./booking-intent-contract.ts";
import {
    validateBookingIntentProposal,
} from "./booking-intent-policy.ts";
import {
    buildBookingIntentHumanInput,
    buildBookingIntentSystemPrompt,
} from "./booking-intent-prompts.ts";
import type {
    BookingIntentScheduledRun,
} from "./booking-intent-runner.ts";

function contentToText(content: unknown): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content
        .map((part) =>
            part &&
            typeof part === "object" &&
            "text" in part &&
            typeof part.text === "string"
                ? part.text
                : ""
        )
        .join("");
}

export function parseBookingIntentLiveOutput(
    content: unknown
): BookingIntentProposal {
    const text = contentToText(content)
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
    if (!text) throw new Error("Booking Intent model returned no text");
    return bookingIntentProposalSchema.parse(JSON.parse(text));
}

export function createBookingIntentLiveModel(): RecommendationChatModel {
    process.env.RECOMMENDATION_ADVISOR_PROVIDER = "openai";
    process.env.RECOMMENDATION_ADVISOR_MODEL = "gpt-5.6-luna";
    return createRecommendationChatModel("advisor", {
        maxTokens: 2000,
        timeoutMs: 120_000,
    });
}

export async function executeBookingIntentLiveCall(params: {
    model: RecommendationChatModel;
    run: BookingIntentScheduledRun;
}) {
    const response = await params.model.invoke([
        new SystemMessage(buildBookingIntentSystemPrompt()),
        new HumanMessage(buildBookingIntentHumanInput(params.run)),
    ]);
    const proposal = parseBookingIntentLiveOutput(response.content);
    const policy = validateBookingIntentProposal({
        proposal,
        exposure: params.run.exposure,
        latestEligibleExposureId: params.run.latestEligibleExposureId,
    });
    return {
        status: policy.accepted
            ? "completed" as const
            : "quality_failure" as const,
        rawOutput: {
            proposal,
            policy: {
                policyVersion: policy.policyVersion,
                accepted: policy.accepted,
                issues: policy.issues,
            },
        },
    };
}

