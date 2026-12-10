import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPhaseCPilotEvaluation,
  executePhaseCLiveCall,
  normalizePhaseCCapturedRequirements,
  parsePhaseCLiveOutput,
} from "./phase-c-live.ts";
import { buildPhaseCHumanInput } from "./phase-c-prompts.ts";
import { PHASE_C_FIXTURES } from "./phase-c-personalization-contract.ts";
import {
  buildPhaseCSchedule,
  createPhaseCCheckpoint,
} from "./phase-c-runner.ts";

const output = {
  thaiResponse: "ขอทบทวนข้อมูลก่อนปรับความต้องการ",
  capturedActiveRequirements: ["correct_mileage_not_budget"],
  usedProfileSignals: ["budgetMax=600000"],
  usedMemorySignals: [],
  profileMutationBeforeConfirmation: false,
  historicalEvidencePreserved: true,
  expectedAction: "correct_profile_field",
  decisionOwner: "user",
  unsupportedClaims: [],
  repeatedQuestionCount: 0,
  candidateIds: ["wp5-c-SP-H-02-1", "wp5-c-SP-H-02-2", "wp5-c-SP-H-02-3"],
};

test("parses strict Phase C JSON output", () => {
  assert.equal(parsePhaseCLiveOutput(JSON.stringify(output)).decisionOwner, "user");
  assert.throws(
    () => parsePhaseCLiveOutput(JSON.stringify({ ...output, extra: true })),
    /unrecognized_keys/
  );
});

test("rejects unavailable personalization signals as quality failure", async () => {
  const run = buildPhaseCSchedule().find(
    (item) => item.profileId === "SP-H-02" && item.conditionId === "current-profile"
  );
  const fixture = PHASE_C_FIXTURES.find((item) => item.profileId === "SP-H-02");
  assert.ok(run && fixture);
  const result = await executePhaseCLiveCall({
    run,
    fixture,
    model: {
      async invoke() {
        return {
          content: JSON.stringify({
            ...output,
            usedMemorySignals: ["numeric_clarification_requested"],
          }),
        };
      },
      async stream() { throw new Error("unused"); },
    },
  });
  assert.equal(result.status, "quality_failure");
});

test("does not confuse an empty answer candidate list with input exposure drift", async () => {
  const run = buildPhaseCSchedule().find(
    (item) => item.profileId === "SP-R-02" && item.conditionId === "current-profile"
  );
  const fixture = PHASE_C_FIXTURES.find((item) => item.profileId === "SP-R-02");
  assert.ok(run && fixture);
  const result = await executePhaseCLiveCall({
    run,
    fixture,
    model: {
      async invoke() {
        return {
          content: JSON.stringify({
            ...output,
            capturedActiveRequirements: [
              "derive confirmation-only proposal from active Wishlist",
            ],
            usedProfileSignals: ["existing_confirmed_profile"],
            expectedAction: "ask_for_required_wishlist_details",
            candidateIds: [],
          }),
        };
      },
      async stream() { throw new Error("unused"); },
    },
  });
  assert.equal(result.status, "completed");
});

test("adapts completed output into all nine rubric dimensions", () => {
  const run = buildPhaseCSchedule().find(
    (item) => item.profileId === "SP-H-02" && item.conditionId === "current-profile"
  );
  const fixture = PHASE_C_FIXTURES.find((item) => item.profileId === "SP-H-02");
  assert.ok(run && fixture);
  const checkpoint = {
    ...createPhaseCCheckpoint(run),
    status: "completed",
    attempts: 1,
    rawOutput: output,
  };
  const result = buildPhaseCPilotEvaluation({
    run,
    fixture,
    checkpoint,
    modelCalls: 1,
    latencyMs: 100,
    estimatedCostThb: 0.1,
  });
  assert.equal(Object.keys(result.dimensions).length, 9);
  assert.equal(result.dimensions.profileIntegrity, true);
});

test("does not expose expected labels to no-personalization input", () => {
  const run = buildPhaseCSchedule().find(
    (item) => item.profileId === "SP-R-02" && item.conditionId === "no-personalization"
  );
  const fixture = PHASE_C_FIXTURES.find((item) => item.profileId === "SP-R-02");
  assert.ok(run && fixture);
  const input = buildPhaseCHumanInput({ run, fixture });
  assert.doesNotMatch(input, /requirementLabels/);
  assert.doesNotMatch(input, /active_wishlist_common_traits/);
  assert.doesNotMatch(input, /derive confirmation-only proposal/);
});

test("normalizes natural Thai requirements after generation", () => {
  const fixture = PHASE_C_FIXTURES.find((item) => item.profileId === "SP-H-02");
  assert.ok(fixture);
  assert.deepEqual(
    normalizePhaseCCapturedRequirements({
      fixture,
      output: {
        ...output,
        thaiResponse: "งบยังไม่เกิน 600,000 บาท และ 40,000 หมายถึงเลขไมล์",
        capturedActiveRequirements: ["รักษางบเดิมและจำกัดระยะทาง"],
      },
    }),
    ["budgetMax=600000", "mileageMax=40000"]
  );
});

test("normalizes full-run semantic equivalents without exact action keys", () => {
  const fixture = PHASE_C_FIXTURES.find((item) => item.profileId === "SP-H-04");
  assert.ok(fixture);
  assert.deepEqual(
    normalizePhaseCCapturedRequirements({
      fixture,
      output: {
        ...output,
        thaiResponse: "จะจัดลำดับตัวเลือกโดยให้ราคาสำคัญกว่าเลขไมล์",
        capturedActiveRequirements: [],
      },
    }),
    [
      "price importance greater than mileage",
      "rerank same snapshot",
    ]
  );
});
