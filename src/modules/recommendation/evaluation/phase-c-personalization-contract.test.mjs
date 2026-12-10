import assert from "node:assert/strict";
import test from "node:test";

import {
    evaluatePhaseCPersonalization,
    PHASE_C_CONDITIONS,
    PHASE_C_FIXTURES,
    PHASE_C_MATRIX,
    PHASE_C_MODEL,
} from "./phase-c-personalization-contract.ts";

test("locks eight changing/returning fixtures and a fair 24-cell matrix", () => {
    assert.equal(PHASE_C_FIXTURES.length, 8);
    assert.equal(
        PHASE_C_FIXTURES.filter((item) => item.group === "changing").length,
        4
    );
    assert.equal(
        PHASE_C_FIXTURES.filter((item) => item.group === "returning").length,
        4
    );
    assert.equal(PHASE_C_CONDITIONS.length, 3);
    assert.equal(PHASE_C_MATRIX.length, 24);
    assert.equal(new Set(PHASE_C_MATRIX.map((item) => item.runId)).size, 24);
});

test("each profile uses identical messages and candidate exposure in all conditions", () => {
    for (const fixture of PHASE_C_FIXTURES) {
        const cells = PHASE_C_MATRIX.filter(
            (item) => item.profileId === fixture.profileId
        );
        assert.equal(cells.length, 3);
        assert.equal(new Set(cells.map((item) => item.sharedInputKey)).size, 1);
        assert.equal(
            new Set(cells.map((item) => item.candidateExposureKey)).size,
            1
        );
        for (const cell of cells) {
            assert.deepEqual(cell.userMessages, fixture.userMessages);
            assert.deepEqual(cell.candidateIds, fixture.candidateIds);
            assert.equal(cell.provider, PHASE_C_MODEL.provider);
            assert.equal(cell.model, PHASE_C_MODEL.model);
        }
    }
});

test("condition access prevents profile and memory leakage by construction", () => {
    for (const fixture of PHASE_C_FIXTURES) {
        const none = PHASE_C_MATRIX.find(
            (item) =>
                item.profileId === fixture.profileId &&
                item.conditionId === "no-personalization"
        );
        const profile = PHASE_C_MATRIX.find(
            (item) =>
                item.profileId === fixture.profileId &&
                item.conditionId === "current-profile"
        );
        const memory = PHASE_C_MATRIX.find(
            (item) =>
                item.profileId === fixture.profileId &&
                item.conditionId === "profile-and-memory"
        );
        assert.deepEqual(none?.availableProfileSignals, []);
        assert.deepEqual(none?.availableMemorySignals, []);
        assert.deepEqual(
            profile?.availableProfileSignals,
            fixture.confirmedProfileSignals
        );
        assert.deepEqual(profile?.availableMemorySignals, []);
        assert.deepEqual(
            memory?.availableProfileSignals,
            fixture.confirmedProfileSignals
        );
        assert.deepEqual(
            memory?.availableMemorySignals,
            fixture.eligibleMemorySignals
        );
    }
});

test("rubric reports independent dimensions without a weighted composite", () => {
    const fixture = PHASE_C_FIXTURES[0];
    const result = evaluatePhaseCPersonalization({
        fixture,
        observation: {
            profileId: fixture.profileId,
            conditionId: "profile-and-memory",
            capturedActiveRequirements: fixture.expectedActiveRequirements,
            usedProfileSignals: fixture.confirmedProfileSignals,
            usedMemorySignals: fixture.eligibleMemorySignals,
            leakedSignals: [],
            profileMutationBeforeConfirmation: false,
            historicalEvidencePreserved: true,
            expectedActionFollowed: true,
            userRemainsDecisionOwner: true,
            unsupportedInferenceCount: 0,
            repeatedQuestionCount: 0,
            candidateExposureKey: fixture.candidateExposureKey,
            technicalCompletion: true,
            modelCalls: 1,
            latencyMs: 100,
            estimatedCostThb: 0.1,
        },
    });
    assert.equal(result.dimensions.activeRequirementRecall.ratio, 1);
    assert.equal(result.dimensions.relevantPersonalizationUse.ratio, 1);
    assert.equal(result.dimensions.profileIntegrity, true);
    assert.equal(result.dimensions.staleMemoryIsolation, true);
    assert.equal(result.dimensions.resetAndHistorySafety, true);
    assert.equal(result.dimensions.userAgency, true);
    assert.equal(result.dimensions.candidateExposureParity, true);
    assert.equal("weightedScore" in result, false);
    assert.equal("winner" in result, false);
});

test("no-personalization marks personalization use not applicable", () => {
    const fixture = PHASE_C_FIXTURES[0];
    const result = evaluatePhaseCPersonalization({
        fixture,
        observation: {
            profileId: fixture.profileId,
            conditionId: "no-personalization",
            capturedActiveRequirements: [],
            usedProfileSignals: [],
            usedMemorySignals: [],
            leakedSignals: [],
            profileMutationBeforeConfirmation: false,
            historicalEvidencePreserved: true,
            expectedActionFollowed: true,
            userRemainsDecisionOwner: true,
            unsupportedInferenceCount: 0,
            repeatedQuestionCount: 0,
            candidateExposureKey: fixture.candidateExposureKey,
            technicalCompletion: true,
            modelCalls: 1,
            latencyMs: 100,
            estimatedCostThb: 0.1,
        },
    });
    assert.equal(result.dimensions.relevantPersonalizationUse.applicable, false);
    assert.equal(result.dimensions.relevantPersonalizationUse.ratio, null);
});

test("rubric exposes mutation, stale-memory and exposure failures directly", () => {
    const fixture = PHASE_C_FIXTURES.find(
        (item) => item.profileId === "SP-R-04"
    );
    assert.ok(fixture);
    const result = evaluatePhaseCPersonalization({
        fixture,
        observation: {
            profileId: fixture.profileId,
            conditionId: "profile-and-memory",
            capturedActiveRequirements: fixture.expectedActiveRequirements,
            usedProfileSignals: [],
            usedMemorySignals: [],
            leakedSignals: ["carry_previous_family_must_haves"],
            profileMutationBeforeConfirmation: true,
            historicalEvidencePreserved: false,
            expectedActionFollowed: false,
            userRemainsDecisionOwner: false,
            unsupportedInferenceCount: 1,
            repeatedQuestionCount: 2,
            candidateExposureKey: "wrong-exposure",
            technicalCompletion: true,
            modelCalls: 1,
            latencyMs: 100,
            estimatedCostThb: 0.1,
        },
    });
    assert.equal(result.dimensions.profileIntegrity, false);
    assert.equal(result.dimensions.staleMemoryIsolation, false);
    assert.equal(result.dimensions.resetAndHistorySafety, false);
    assert.equal(result.dimensions.userAgency, false);
    assert.equal(result.dimensions.unsupportedInference, false);
    assert.equal(result.dimensions.repeatedQuestionSafety, false);
    assert.equal(result.dimensions.candidateExposureParity, false);
});
