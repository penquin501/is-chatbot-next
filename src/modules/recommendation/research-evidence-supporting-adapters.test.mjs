import assert from "node:assert/strict";
import test from "node:test";
import { buildSupportingResearchEvidenceInput } from "./research-evidence-supporting-adapters.ts";

test("supports every RC-12 through RC-35 with the registry metric", () => {
  for (let number = 12; number <= 35; number += 1) {
    const rcId = `RC-${String(number).padStart(2, "0")}`;
    const input = buildSupportingResearchEvidenceInput({
      rcId,
      value: { evaluated: true },
      recordCount: 1,
      denominator: "cases=1",
      sourceRef: `${rcId.toLowerCase()}-artifact-v1`,
      limitation: "ใช้ได้เฉพาะ protocol ที่ระบุ",
      protocolVersion: "supporting-v1",
    });
    assert.equal(input.rcId, rcId);
    assert.ok(input.metricName.length > 0);
  }
});

test("rejects RC outside the supporting range", () => {
  assert.throws(() => buildSupportingResearchEvidenceInput({
    rcId: "RC-11",
    value: {},
    recordCount: 1,
    denominator: "cases=1",
    sourceRef: "wrong-range",
    limitation: "limited",
    protocolVersion: "v1",
  }), /RC-12 through RC-35/);
});
