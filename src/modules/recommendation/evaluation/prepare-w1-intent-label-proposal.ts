import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

const OUTPUT_DIR = path.join(
  process.cwd(),
  "artifacts",
  "w1",
  "post-wp6-w1-understanding-v1"
);

const proposedLabels: Record<string, { label: string; ambiguity: string | null }> = {
  "SP-A-01:1": { label: "in_scope", ambiguity: "numeric" },
  "SP-A-02:1": { label: "in_scope", ambiguity: "term_and_priority" },
  "SP-A-03:1": { label: "in_scope", ambiguity: "reference" },
  "SP-A-04:1": { label: "in_scope", ambiguity: "priority_relation" },
  "SP-H-02:2": { label: "in_scope", ambiguity: "numeric" },
  "SP-R-04:1": { label: "reset", ambiguity: "reset_confirmation_required" },
};

const poConfirmed = new Set(
  SYNTHETIC_PROFILE_DATASET.profiles.flatMap((profile) =>
    profile.userMessages.map((_, turnIndex) => `${profile.id}:${turnIndex + 1}`)
  )
);

const proposal = SYNTHETIC_PROFILE_DATASET.profiles.flatMap((profile) =>
  profile.userMessages.map((message, turnIndex) => {
    const key = `${profile.id}:${turnIndex + 1}`;
    const proposed = proposedLabels[key] ?? { label: "in_scope", ambiguity: null };
    return {
    profileId: profile.id,
    group: profile.group,
    turnIndex: turnIndex + 1,
    input: message,
    proposedLabel: proposed.label,
    ambiguity: proposed.ambiguity,
    reviewRequired: !poConfirmed.has(key),
    approvalStatus: poConfirmed.has(key) ? "PO_confirmed" : "proposed",
    reviewReason:
      "Proposal only. PO/researcher must confirm label using previous-assistant-context rules before W1.",
    };
  })
);

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const outputPath = path.join(OUTPUT_DIR, "intent-label-proposal.json");
  await writeFile(
    outputPath,
    `${JSON.stringify(
      {
        schemaVersion: "w1-intent-label-proposal-v1",
        status: "locked_by_po",
        datasetVersion: SYNTHETIC_PROFILE_DATASET.datasetVersion,
        labelDictionaryVersion: "INTENT_LABEL_DICTIONARY-v1",
        providerCalled: false,
        records: proposal,
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  console.log(
    JSON.stringify({
      outputPath,
      profileCount: SYNTHETIC_PROFILE_DATASET.profiles.length,
      turnCount: proposal.length,
      status: "locked_by_po",
      poConfirmedRecords: proposal.filter((record) => record.approvalStatus === "PO_confirmed").length,
      providerCalled: false,
    })
  );
}

void main();
