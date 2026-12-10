import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const experimentId =
  process.env.W1_ARTIFACT_ID?.trim() || "post-wp6-w1-understanding-v1";
const root = path.join(process.cwd(), "artifacts", "w1", experimentId);

const runnerOrContractGap = new Set([
  "SP-H-01",
  "SP-H-04",
  "SP-R-02",
  "SP-R-03",
  "SP-R-04",
]);

const clarificationContractGap = new Set([
  "SP-C-01",
  "SP-A-03",
  "SP-A-04",
  "SP-H-03",
  "SP-R-02",
]);

const modelQualityGap = new Set(["SP-S-04", "SP-C-02", "SP-C-06"]);

type FailureResult = {
  status?: string;
  observation?: { stateEvidence?: { status?: string } };
  evaluation?: { stateEvidence?: { status?: string } };
};

function classify(profileId: string, caseType: string) {
  if (caseType === "intent" && profileId === "SP-R-04") {
    return {
      category: "model_quality_gap",
      reason: "Expected reset but observed in_scope",
      claimable: true,
    };
  }
  if (runnerOrContractGap.has(profileId)) {
    return {
      category: clarificationContractGap.has(profileId)
        ? "runner_or_contract_gap_with_clarification_gap"
        : "runner_or_contract_gap",
      reason: "Current runner/evaluator does not fully provide the required What-if, returning, booking or state context",
      claimable: false,
    };
  }
  if (clarificationContractGap.has(profileId)) {
    return {
      category: "clarification_contract_gap",
      reason: "Observed clarification did not satisfy the locked target policy",
      claimable: false,
    };
  }
  if (modelQualityGap.has(profileId)) {
    return {
      category: "model_quality_gap",
      reason: "Model omitted or invented a requirement field despite available input",
      claimable: true,
    };
  }
  return {
    category: "unclassified",
    reason: "Requires manual review",
    claimable: false,
  };
}

function hasInsufficientStateEvidence(result: FailureResult): boolean {
  return result?.observation?.stateEvidence?.status === "insufficient" ||
    result?.evaluation?.stateEvidence?.status === "insufficient";
}

async function main() {
  const report = JSON.parse(
    await readFile(path.join(root, "report.json"), "utf8")
  ) as {
    results: Array<{
      profileId: string;
      caseType: string;
      turnIndex?: number;
      result: FailureResult;
    }>;
  };
  const failures = report.results
    .filter((item) => {
      const status = item.caseType === "intent"
        ? item.result?.status
        : item.result?.status;
      return status !== "success" && status !== "supported";
    })
    .map((item) => ({
      profileId: item.profileId,
      caseType: item.caseType,
      turnIndex: item.turnIndex ?? null,
      status: item.result?.status ?? "missing",
      classification: hasInsufficientStateEvidence(item.result)
        ? {
            category: "insufficient_state_evidence",
            reason: "The raw extraction does not prove the required state transition or protected history",
            claimable: false,
          }
        : classify(item.profileId, item.caseType),
    }));
  const summary = failures.reduce<Record<string, number>>((counts, item) => {
    const category = item.classification.category;
    counts[category] = (counts[category] ?? 0) + 1;
    return counts;
  }, {});
  const output = {
    schemaVersion: "w1-failure-taxonomy-v1",
    sourceReport: "report.json",
    providerRerun: process.env.W1_PROVIDER_RERUN === "true",
    failures,
    summary,
    interpretation: "Only failures classified as model_quality_gap are eligible for a model-quality claim; runner/contract gaps require correction and rerun before judging the model.",
  };
  const outputPath = path.join(root, "failure-taxonomy.json");
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ outputPath, failureCount: failures.length, summary }));
}

void main();
