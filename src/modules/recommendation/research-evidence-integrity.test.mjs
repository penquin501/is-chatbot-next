import assert from "node:assert/strict";
import test from "node:test";
import { getAuthenticatedUserId } from "../../lib/supabase/authenticated-user.ts";
import { buildResearchEvidenceExport, researchEvidenceCsv } from "./research-evidence-export.ts";
import { researchCaseRegistry } from "./research-evidence-registry.ts";

const fixtureRows = [
  {
    rc_id: "RC-01",
    metric_name: "intent_accuracy_macro_f1",
    evidence_type: "evaluation",
    source_table: "evaluation_artifacts",
    source_ref: "fixture:rc-01:v1",
    value: { macroF1: 0.84 },
    denominator: "labeled_cases=50",
    limitation: "ใช้ได้เฉพาะชุดทดสอบจำลองนี้",
    status: "supported",
    protocol_version: "fixture-v1",
  },
  {
    rc_id: "RC-02",
    metric_name: "profile_field_f1_completeness",
    evidence_type: "evaluation",
    source_table: "evaluation_artifacts",
    source_ref: "fixture:rc-02:v1",
    value: { completeness: 0.78 },
    denominator: "labeled_fields=120",
    limitation: "ยังไม่ครอบคลุมผู้ใช้จริงทุกกลุ่ม",
    status: "supported",
    protocol_version: "fixture-v1",
  },
  {
    rc_id: "RC-02",
    metric_name: "profile_field_f1_completeness",
    evidence_type: "evaluation",
    source_table: "evaluation_artifacts",
    source_ref: "fixture:rc-02:v2",
    value: { completeness: 0.76 },
    denominator: "labeled_fields=80",
    limitation: "เป็นผลจากชุดทดสอบย่อย",
    status: "insufficient",
    protocol_version: "fixture-v1",
  },
];

function createFixtureDatabase() {
  return {
    async query(text) {
      assert.match(text, /FROM public\.research_evidence_records/);
      return { rows: fixtureRows };
    },
  };
}

function parseCsvLine(line) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    const next = line[index + 1];
    if (character === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
      continue;
    }
    if (character === '"') {
      quoted = !quoted;
      continue;
    }
    if (character === "," && !quoted) {
      cells.push(cell);
      cell = "";
      continue;
    }
    cell += character;
  }
  cells.push(cell);
  return cells;
}

test("replays the same evidence fixture into a deterministic export", async () => {
  const database = createFixtureDatabase();
  const first = await buildResearchEvidenceExport(database);
  const replay = await buildResearchEvidenceExport(database);

  assert.deepEqual(replay, first);
  assert.equal(first.length, 35);
  assert.equal(first.find((item) => item.rc.id === "RC-01")?.status, "supported");
  assert.equal(first.find((item) => item.rc.id === "RC-02")?.records.length, 2);
  assert.equal(first.find((item) => item.rc.id === "RC-03")?.status, "not_run");
});

test("keeps JSON and CSV exports consistent with the same evidence payload", async () => {
  const payload = await buildResearchEvidenceExport(createFixtureDatabase());
  const jsonPayload = JSON.parse(JSON.stringify(payload));
  const csvLines = researchEvidenceCsv(payload).split("\n");
  const header = parseCsvLine(csvLines.shift());

  assert.deepEqual(header, [
    "rcId",
    "question",
    "metric",
    "status",
    "sourceTable",
    "sourceRef",
    "denominator",
    "limitation",
    "allowedClaim",
  ]);

  const expectedRows = jsonPayload.flatMap((item) => {
    const records = item.records.length === 0
      ? [[item.rc.id, item.rc.question, item.rc.metric, item.status, "", "", "", "no evidence record", item.allowedClaim]]
      : item.records.map((record) => [
        item.rc.id,
        item.rc.question,
        record.metric_name,
        item.status,
        record.source_table,
        record.source_ref,
        record.denominator ?? "",
        record.limitation,
        item.allowedClaim,
      ]);
    return records;
  });

  assert.equal(csvLines.length, expectedRows.length);
  assert.deepEqual(csvLines.map(parseCsvLine), expectedRows);
});

test("accepts a valid authenticated user and rejects an absent user", async () => {
  const validClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: "local-fixture-user" } }, error: null };
      },
    },
  };
  assert.equal(await getAuthenticatedUserId(validClient), "local-fixture-user");

  const invalidClient = {
    auth: {
      async getUser() {
        return { data: { user: null }, error: null };
      },
    },
  };
  await assert.rejects(
    () => getAuthenticatedUserId(invalidClient),
    { name: "AuthenticationRequiredError", message: "Authentication required" },
  );
});

test("keeps the replay fixture aligned with the registered RC set", () => {
  const registeredIds = new Set(researchCaseRegistry().map((item) => item.id));
  for (const row of fixtureRows) assert.equal(registeredIds.has(row.rc_id), true);
});
