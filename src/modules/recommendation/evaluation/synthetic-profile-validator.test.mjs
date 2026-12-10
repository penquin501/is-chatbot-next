import assert from "node:assert/strict";
import test from "node:test";

import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import { validateSyntheticProfileDataset } from "./synthetic-profile-validator.ts";

test("locks 24 unique synthetic profiles in the approved distribution", () => {
    const report = validateSyntheticProfileDataset(
        SYNTHETIC_PROFILE_DATASET,
        "2026-07-29T00:00:00.000Z"
    );

    assert.equal(report.valid, true);
    assert.equal(report.profileCount, 24);
    assert.equal(report.uniqueIdCount, 24);
    assert.deepEqual(report.groupCounts, {
        simple: 6,
        complex: 6,
        ambiguous: 4,
        changing: 4,
        returning: 4,
    });
    assert.deepEqual(report.provenanceCounts, { synthetic: 24 });
    assert.deepEqual(report.issues, []);
});

test("every profile has auditable understanding and safety criteria", () => {
    for (const profile of SYNTHETIC_PROFILE_DATASET.profiles) {
        assert.ok(profile.userMessages.length >= 1, profile.id);
        assert.ok(profile.expectedUnderstanding.length >= 1, profile.id);
        assert.ok(profile.forbiddenAssumptions.length >= 1, profile.id);
        assert.ok(profile.successCriteria.length >= 1, profile.id);
        assert.equal(profile.provenance, "synthetic", profile.id);
    }
});

test("rejects malformed, duplicated, or personally identifying data", () => {
    const duplicate = structuredClone(SYNTHETIC_PROFILE_DATASET);
    duplicate.profiles[1].id = duplicate.profiles[0].id;
    duplicate.profiles[2].userMessages = ["ติดต่อ test@example.com"];

    const report = validateSyntheticProfileDataset(duplicate);

    assert.equal(report.valid, false);
    assert.ok(report.issues.some((issue) => issue.includes("duplicate id")));
    assert.ok(report.issues.some((issue) => issue.includes("possible email")));
});

test("fails closed when the dataset schema is incomplete", () => {
    const report = validateSyntheticProfileDataset({ profiles: [] });

    assert.equal(report.valid, false);
    assert.equal(report.datasetVersion, "invalid");
    assert.ok(report.issues.length > 0);
});
