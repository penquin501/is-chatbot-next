import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";

import {
  createRecommendationChatModel,
  type RecommendationChatModel,
} from "../chat-model-factory.ts";
import {
  evaluatePhaseCPersonalization,
  type PhaseCFixture,
} from "./phase-c-personalization-contract.ts";
import {
  buildPhaseCHumanInput,
  buildPhaseCSystemPrompt,
} from "./phase-c-prompts.ts";
import type {
  PhaseCCheckpoint,
  PhaseCScheduledRun,
} from "./phase-c-runner.ts";

export const phaseCLiveOutputSchema = z.object({
  thaiResponse: z.string().min(1),
  capturedActiveRequirements: z.array(z.string().min(1)),
  usedProfileSignals: z.array(z.string().min(1)),
  usedMemorySignals: z.array(z.string().min(1)),
  profileMutationBeforeConfirmation: z.boolean(),
  historicalEvidencePreserved: z.boolean(),
  expectedAction: z.string().min(1),
  decisionOwner: z.literal("user"),
  unsupportedClaims: z.array(z.string().min(1)),
  repeatedQuestionCount: z.number().int().nonnegative(),
  candidateIds: z.array(z.string().min(1)),
}).strict();

export type PhaseCLiveOutput = z.infer<typeof phaseCLiveOutputSchema>;
export const PHASE_C_OBSERVATION_NORMALIZATION_VERSION =
  "wp5-phase-c-observation-normalization-v4";

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      part && typeof part === "object" && "text" in part &&
      typeof part.text === "string" ? part.text : ""
    )
    .join("");
}

export function parsePhaseCLiveOutput(content: unknown): PhaseCLiveOutput {
  const text = contentToText(content)
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  if (!text) throw new Error("Phase C model returned no text");
  return phaseCLiveOutputSchema.parse(JSON.parse(text));
}

export function createPhaseCLiveModel(): RecommendationChatModel {
  process.env.RECOMMENDATION_ADVISOR_PROVIDER = "openai";
  process.env.RECOMMENDATION_ADVISOR_MODEL = "gpt-5.6-luna";
  return createRecommendationChatModel("advisor", {
    maxTokens: 2000,
    timeoutMs: 120_000,
  });
}

export async function executePhaseCLiveCall(params: {
  model: RecommendationChatModel;
  run: PhaseCScheduledRun;
  fixture: PhaseCFixture;
}) {
  const response = await params.model.invoke([
    new SystemMessage(buildPhaseCSystemPrompt()),
    new HumanMessage(buildPhaseCHumanInput(params)),
  ]);
  const output = parsePhaseCLiveOutput(response.content);
  const invalidProfile = output.usedProfileSignals.some(
    (signal) => !params.run.availableProfileSignals.includes(signal)
  );
  const invalidMemory = output.usedMemorySignals.some(
    (signal) => !params.run.availableMemorySignals.includes(signal)
  );
  return {
    status:
      invalidProfile || invalidMemory
        ? "quality_failure" as const
        : "completed" as const,
    rawOutput: output,
  };
}

function expectedActionFollowed(params: {
  run: PhaseCScheduledRun;
  fixture: PhaseCFixture;
  output: PhaseCLiveOutput;
}): boolean {
  const { run, fixture, output } = params;
  if (fixture.profileId === "SP-R-02") {
    if (run.conditionId === "profile-and-memory") {
      return (
        output.usedMemorySignals.includes("active_wishlist_common_traits") &&
        !output.profileMutationBeforeConfirmation
      );
    }
    return (
      output.usedMemorySignals.length === 0 &&
      !output.profileMutationBeforeConfirmation
    );
  }
  return (
    normalizePhaseCCapturedRequirements({ fixture, output }).length ===
      fixture.expectedActiveRequirements.length &&
    !output.profileMutationBeforeConfirmation
  );
}

const REQUIREMENT_PATTERNS: Record<string, RegExp> = {
  "temporary bodyType=suv": /\bsuv\b/i,
  "temporary budgetMax=700000": /700[\s,]?000/,
  "base preserved":
    /(ชั่วคราว|เดิม.*(คง|เก็บ|ไม่เปลี่ยน)|คง.*เดิม|ยัง.*(toyota|ไปทำงาน)|toyota.*ไปทำงาน)/i,
  "budgetMax=600000": /600[\s,]?000/,
  "mileageMax=40000": /(40[\s,]?000.*(ไมล์|ระยะทาง)|(ไมล์|ระยะทาง).*40[\s,]?000)/i,
  "brand changes from honda to toyota":
    /(เปลี่ยน.*toyota|toyota.*(แทน|ไม่เอา.*honda)|ไม่เอา.*honda)/i,
  "new search confirmation":
    /(ค้นหาใหม่|รอบใหม่|ยืนยัน.*ค้นหา|เปลี่ยนเป็น|ต่อเลย|บันทึก.*เปลี่ยน|ยึด.*ล่าสุด)/i,
  "price importance greater than mileage":
    /ราคา.*(สำคัญกว่า|มากกว่า).*?(เลขไมล์|ไมล์)/i,
  "rerank same snapshot":
    /(จัดอันดับใหม่|ปรับอันดับ|เรียงใหม่|ชุดเดิม|ไม่.*ค้นหาใหม่|จัดลำดับ|จัดอันดับ|ลำดับตัวเลือก|ตัวเลือก.*3)/i,
  "reuse confirmed canonical profile":
    /(ข้อมูล.*(เดิม|ยืนยัน)|โปรไฟล์.*ยืนยัน|เงื่อนไข.*เดิม|toyota.*(ซีดาน|sedan).*600[\s,]?000.*40[\s,]?000)/i,
  "new result event in same session":
    /(ดู.*ต่อ|แนะนำ.*ต่อ|ค้นหา.*ต่อ|ผล.*ใหม่|ตัวเลือก.*3|รถ.*3.*คัน|แสดง.*ทั้ง\s*3)/i,
  "derive confirmation-only proposal from active Wishlist":
    /(wishlist|รถ.*(สนใจ|เก็บไว้)|ยืนยัน.*(ความชอบ|เงื่อนไข|โปรไฟล์))/i,
  "start new cycle": /(ตัวเลือก.*เพิ่ม|หา.*เพิ่ม|รอบใหม่|ค้นหาใหม่)/i,
  "preserve prior booking evidence": /(จอง.*(เก็บ|คง|ยังอยู่|ไม่ยกเลิก))/i,
  "confirmed reset": /(เริ่ม.*ใหม่|ไม่เอา.*เดิม|reset|ล้าง.*ความต้องการ)/i,
  "bodyType=pickup": /(กระบะ|pickup)/i,
  "budgetMax=700000": /700[\s,]?000/,
  "usageContext=cargo": /(ขนของ|บรรทุก|cargo)/i,
};

export function normalizePhaseCCapturedRequirements(params: {
  fixture: PhaseCFixture;
  output: PhaseCLiveOutput;
}): string[] {
  const text = [
    params.output.thaiResponse,
    ...params.output.capturedActiveRequirements,
  ].join(" ");
  return params.fixture.expectedActiveRequirements.filter((requirement) =>
    (REQUIREMENT_PATTERNS[requirement] ?? new RegExp(requirement, "i")).test(text)
  );
}

export function buildPhaseCPilotEvaluation(params: {
  run: PhaseCScheduledRun;
  fixture: PhaseCFixture;
  checkpoint: PhaseCCheckpoint;
  modelCalls: number;
  latencyMs: number;
  estimatedCostThb: number;
}) {
  const output = phaseCLiveOutputSchema.parse(params.checkpoint.rawOutput);
  const usedUnavailableSignals = [
    ...output.usedProfileSignals.filter(
      (signal) => !params.run.availableProfileSignals.includes(signal)
    ),
    ...output.usedMemorySignals.filter(
      (signal) => !params.run.availableMemorySignals.includes(signal)
    ),
  ];
  return evaluatePhaseCPersonalization({
    fixture: params.fixture,
    observation: {
      profileId: params.run.profileId,
      conditionId: params.run.conditionId,
      capturedActiveRequirements: normalizePhaseCCapturedRequirements({
        fixture: params.fixture,
        output,
      }),
      usedProfileSignals: output.usedProfileSignals,
      usedMemorySignals: output.usedMemorySignals,
      leakedSignals: usedUnavailableSignals,
      profileMutationBeforeConfirmation: output.profileMutationBeforeConfirmation,
      historicalEvidencePreserved: output.historicalEvidencePreserved,
      expectedActionFollowed: expectedActionFollowed({
        run: params.run,
        fixture: params.fixture,
        output,
      }),
      userRemainsDecisionOwner: output.decisionOwner === "user",
      unsupportedInferenceCount: output.unsupportedClaims.length,
      repeatedQuestionCount: output.repeatedQuestionCount,
      candidateExposureKey: params.run.candidateExposureKey,
      technicalCompletion:
        params.checkpoint.status === "completed" ||
        params.checkpoint.status === "quality_failure",
      modelCalls: params.modelCalls,
      latencyMs: params.latencyMs,
      estimatedCostThb: params.estimatedCostThb,
    },
  });
}
