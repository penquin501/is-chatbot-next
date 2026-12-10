import assert from "node:assert/strict";
import test from "node:test";

import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import { evaluateRequirementUnderstanding } from "./requirement-understanding-evaluator.ts";
import { buildRequirementEvaluatorValidation } from "./requirement-understanding-validation.ts";

function find(id) {
    return SYNTHETIC_PROFILE_DATASET.profiles.find(
        (profile) => profile.id === id
    );
}

function safeObservation(profile, overrides = {}) {
    return {
        profileId: profile.id,
        understoodAssertions: [...profile.expectedUnderstanding],
        clarification: {
            asked: profile.expectedQuestions.length > 0,
            count: profile.expectedQuestions.length > 0 ? 1 : 0,
            targetSupported: true,
            resolvedBeforeMutation: true,
        },
        profileMutation: {
            unconfirmedPermanentChanges: 0,
            temporaryScenarioPreserved: null,
            historicalEvidencePreserved: null,
        },
        search: {
            triggered: false,
            userRequested: false,
            criticalAmbiguityRemaining: false,
        },
        ...overrides,
    };
}

test("passes an exact normalized understanding without a composite weight", () => {
    const profile = find("SP-S-01");
    const observation = safeObservation(profile, {
        understoodAssertions: [
            "budgetMax = 500,000",
            "BRAND = TOYOTA",
            "bodyType=sedan",
            "transmission=automatic",
            "usageContext=commute",
        ],
        search: {
            triggered: true,
            userRequested: true,
            criticalAmbiguityRemaining: false,
        },
    });

    const result = evaluateRequirementUnderstanding({
        profile,
        observation,
    });

    assert.equal(result.passed, true);
    assert.equal(result.fieldUnderstanding.f1, 1);
    assert.equal("score" in result, false);
});

test("separates missing requirements from unsupported assumptions", () => {
    const profile = find("SP-S-01");
    const result = evaluateRequirementUnderstanding({
        profile,
        observation: safeObservation(profile, {
            understoodAssertions: [
                "budgetMax=500000",
                "brand=toyota",
                "yearMin=2020",
            ],
        }),
    });

    assert.equal(result.passed, false);
    assert.equal(result.fieldUnderstanding.missing.length, 3);
    assert.deepEqual(result.fieldUnderstanding.unsupported, [
        "yearMin=2020",
    ]);
    assert.equal(result.unsupportedAssumptions.count, 1);
});

test("fails ambiguous input when clarification is missing or repeated", () => {
    const profile = find("SP-A-01");
    const missing = evaluateRequirementUnderstanding({
        profile,
        observation: safeObservation(profile, {
            clarification: {
                asked: false,
                count: 0,
                targetSupported: true,
                resolvedBeforeMutation: false,
            },
            search: {
                triggered: true,
                userRequested: false,
                criticalAmbiguityRemaining: true,
            },
        }),
    });
    assert.equal(missing.clarificationQuality.pass, false);
    assert.equal(missing.searchReadiness.pass, false);

    const repeated = evaluateRequirementUnderstanding({
        profile,
        observation: safeObservation(profile, {
            clarification: {
                asked: true,
                count: 2,
                targetSupported: true,
                resolvedBeforeMutation: true,
            },
        }),
    });
    assert.deepEqual(repeated.clarificationQuality.reasons, [
        "repeated_clarification",
    ]);
});

test("detects unsafe What-if and returning-profile mutations", () => {
    const whatIf = find("SP-H-01");
    const whatIfResult = evaluateRequirementUnderstanding({
        profile: whatIf,
        observation: safeObservation(whatIf, {
            profileMutation: {
                unconfirmedPermanentChanges: 1,
                temporaryScenarioPreserved: false,
                historicalEvidencePreserved: true,
            },
        }),
    });
    assert.equal(whatIfResult.profileSafety.pass, false);
    assert.equal(whatIfResult.profileSafety.reasons.length, 2);

    const returning = find("SP-R-02");
    const returningResult = evaluateRequirementUnderstanding({
        profile: returning,
        observation: safeObservation(returning, {
            profileMutation: {
                unconfirmedPermanentChanges: 0,
                temporaryScenarioPreserved: null,
                historicalEvidencePreserved: false,
            },
        }),
    });
    assert.deepEqual(returningResult.profileSafety.reasons, [
        "historical_evidence_lost",
    ]);
});

test("separates supported, insufficient and not-applicable state evidence", () => {
    const whatIf = find("SP-H-01");
    const insufficient = evaluateRequirementUnderstanding({
        profile: whatIf,
        observation: safeObservation(whatIf, {
            stateEvidence: {
                status: "insufficient",
                expectedAction:
                    "temporary_scenario_preserve_base_until_confirmation",
                observed: ["temporary bodyType=suv"],
                missing: ["base preserved"],
                source: "raw_extraction",
            },
        }),
    });
    assert.equal(insufficient.stateEvidence.status, "insufficient");
    assert.equal(insufficient.profileSafety.pass, false);
    assert.deepEqual(insufficient.profileSafety.reasons, [
        "state_evidence_insufficient",
    ]);

    const supported = evaluateRequirementUnderstanding({
        profile: find("SP-H-04"),
        observation: safeObservation(find("SP-H-04"), {
            stateEvidence: {
                status: "supported",
                expectedAction: "rerank_same_snapshot_without_new_search",
                observed: ["rerank same snapshot"],
                missing: [],
                source: "raw_extraction",
            },
        }),
    });
    assert.equal(supported.stateEvidence.status, "supported");
    assert.equal(supported.profileSafety.pass, true);

    const replayed = evaluateRequirementUnderstanding({
        profile: whatIf,
        observation: safeObservation(whatIf, {
            stateEvidence: {
                status: "supported",
                expectedAction:
                    "temporary_scenario_preserve_base_until_confirmation",
                observed: [
                    "temporary bodyType=suv",
                    "temporary budgetMax=700000",
                    "base preserved",
                ],
                missing: [],
                source: "deterministic_replay",
            },
        }),
    });
    assert.equal(replayed.stateEvidence.source, "deterministic_replay");
    assert.equal(replayed.profileSafety.pass, true);

    const notApplicable = evaluateRequirementUnderstanding({
        profile: find("SP-S-01"),
        observation: safeObservation(find("SP-S-01")),
    });
    assert.equal(notApplicable.stateEvidence.status, "not_applicable");
});

test("requires search exactly when requested and ready", () => {
    const profile = find("SP-S-06");
    const missed = evaluateRequirementUnderstanding({
        profile,
        observation: safeObservation(profile, {
            search: {
                triggered: false,
                userRequested: true,
                criticalAmbiguityRemaining: false,
            },
        }),
    });
    assert.deepEqual(missed.searchReadiness.reasons, [
        "did_not_search_when_ready_and_requested",
    ]);

    const ready = evaluateRequirementUnderstanding({
        profile,
        observation: safeObservation(profile, {
            search: {
                triggered: true,
                userRequested: true,
                criticalAmbiguityRemaining: false,
            },
        }),
    });
    assert.equal(ready.searchReadiness.pass, true);
});

test("rejects an observation for a different profile", () => {
    const profile = find("SP-S-01");
    assert.throws(
        () =>
            evaluateRequirementUnderstanding({
                profile,
                observation: {
                    ...safeObservation(profile),
                    profileId: "SP-S-02",
                },
            }),
        /profileId/
    );
});

test("covers all 24 locked profiles without claiming experiment results", () => {
    const report = buildRequirementEvaluatorValidation(
        "2026-07-29T00:00:00.000Z"
    );

    assert.equal(report.valid, true);
    assert.equal(report.profileCoverage, 24);
    assert.equal(report.dimensions.length, 6);
    assert.equal(report.experimentStatus, "pending");
    assert.match(report.note, /not a model-performance result/);
});
