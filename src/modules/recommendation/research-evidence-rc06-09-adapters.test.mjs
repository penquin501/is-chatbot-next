import assert from "node:assert/strict";
import test from "node:test";
import { buildRc06RuntimeInput, buildRc07AgreementInput, buildRc08SynthesisInput, buildRc09InventoryInput } from "./research-evidence-rc06-09-adapters.ts";

test("builds traceable inputs for RC-06 through RC-09", () => {
  const common = {
    sourceTable: "evaluation_artifacts",
    sourceRef: "artifact-v1",
    recordCount: 10,
    denominator: "evaluated_cases=10",
    value: { passed: 9, total: 10 },
    limitation: "ใช้ได้เฉพาะ protocol นี้",
    protocolVersion: "protocol-v1",
  };
  assert.deepEqual([
    buildRc06RuntimeInput(common).rcId,
    buildRc07AgreementInput({ ...common, sourceTable: "adjudication_records" }).rcId,
    buildRc08SynthesisInput({ ...common, sourceTable: "business_evidence_claims" }).rcId,
    buildRc09InventoryInput({ ...common, sourceTable: "business_inventory_snapshots" }).rcId,
  ], ["RC-06", "RC-07", "RC-08", "RC-09"]);
  assert.equal(buildRc07AgreementInput({ ...common, sourceTable: "adjudication_records" }).sourceTable, "adjudication_records");
});
