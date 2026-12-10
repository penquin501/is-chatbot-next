import assert from "node:assert/strict";
import test from "node:test";
import { ingestResearchEvaluationResults } from "./research-evidence-ingestion.ts";

test("ingestion orchestrator sends Phase A and additional evidence through the gate", async () => {
  const writes = [];
  const database = {
    async query(_text, values) {
      writes.push(values);
      return { rows: [] };
    },
  };
  const result = await ingestResearchEvaluationResults(database, {
    phaseA: {
      experimentId: "phase-a-v1",
      protocolVersion: "protocol-v1",
      completedConversations: 10,
      passedConversations: 8,
      limitations: ["synthetic profiles"],
    },
    additional: [{
      rcId: "RC-07",
      metricName: "human_evaluator_agreement",
      evidenceType: "adjudicated",
      sourceTable: "adjudication_records",
      sourceRef: "adjudication-v1",
      value: { agreement: 0.8 },
      recordCount: 10,
      denominator: "adjudicated_cases=10",
      limitation: "ใช้ได้เฉพาะชุด adjudication นี้",
      protocolVersion: "protocol-v1",
    }],
  });
  assert.equal(result.attempted, 3);
  assert.equal(result.supported, 2);
  assert.equal(result.insufficient, 1);
  assert.equal(writes.length, 3);
});

test("does not run an empty ingestion batch", async () => {
  await assert.rejects(
    () => ingestResearchEvaluationResults({ query: async () => ({ rows: [] }) }, {}),
    /requires at least one evaluator result/,
  );
});
