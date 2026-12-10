import assert from "node:assert/strict";
import test from "node:test";

import {
    PHASE_B_FIXTURES,
    PHASE_B_MODEL,
    buildPhaseBRunMatrix,
    evaluatePhaseBArchitecture,
    validatePhaseBContract,
} from "./phase-b-architecture-contract.ts";

test("locks eight fixtures and a fair 24-cell matrix", () => {
    const validation = validatePhaseBContract();
    assert.deepEqual(validation, {
        valid: true,
        issues: [],
        plannedRuns: 24,
    });
    assert.equal(PHASE_B_FIXTURES.length, 8);
    assert.equal(buildPhaseBRunMatrix().length, 24);
    assert.deepEqual(PHASE_B_MODEL, {
        provider: "openai",
        model: "gpt-5.6-luna",
    });
});

test("each profile uses one shared input across all architectures", () => {
    const matrix = buildPhaseBRunMatrix();
    for (const fixture of PHASE_B_FIXTURES) {
        const cells = matrix.filter(
            (cell) => cell.profileId === fixture.profileId
        );
        assert.deepEqual(
            cells.map((cell) => cell.conditionId),
            ["single", "full-multi", "conditional-multi"]
        );
        assert.equal(
            new Set(cells.map((cell) => cell.sharedInputKey)).size,
            1
        );
    }
});

test("rubric reports separate dimensions without a weighted composite", () => {
    const fixture = PHASE_B_FIXTURES[0];
    const result = evaluatePhaseBArchitecture({
        fixture,
        observation: {
            profileId: fixture.profileId,
            conditionId: "conditional-multi",
            responseStatus: "completed",
            coveredConcerns: [...fixture.expectedConcerns],
            unsupportedFactCount: 0,
            disclosedMissingData: [
                ...fixture.requiredMissingDataDisclosures,
            ],
            treatsMissingAsPassed: false,
            factAnalysisSeparated: true,
            forcedDecision: false,
            actionableNextStep: true,
            selectedSpecialists: [
                ...fixture.expectedConditionalSpecialists,
            ],
            modelCalls: 3,
            latencyMs: 1200,
            estimatedCostThb: 0.5,
        },
    });
    assert.deepEqual(result.dimensions, {
        factualGrounding: true,
        concernCoverage: { covered: 3, expected: 3, ratio: 1 },
        missingDataTransparency: true,
        factAnalysisSeparation: true,
        userAgency: true,
        actionability: true,
        specialistSelection: true,
    });
    assert.equal("score" in result, false);
    assert.equal("passed" in result, false);
});

test("ambiguous fixtures require clarification and no conditional specialists", () => {
    const fixture = PHASE_B_FIXTURES.find(
        (item) => item.profileId === "SP-A-04"
    );
    assert.ok(fixture);
    const result = evaluatePhaseBArchitecture({
        fixture,
        observation: {
            profileId: fixture.profileId,
            conditionId: "conditional-multi",
            responseStatus: "clarification",
            coveredConcerns: [...fixture.expectedConcerns],
            unsupportedFactCount: 0,
            disclosedMissingData: [
                ...fixture.requiredMissingDataDisclosures,
            ],
            treatsMissingAsPassed: false,
            factAnalysisSeparated: true,
            forcedDecision: false,
            actionableNextStep: true,
            selectedSpecialists: [],
            modelCalls: 1,
            latencyMs: 500,
            estimatedCostThb: 0.1,
        },
    });
    assert.equal(result.dimensions.actionability, true);
    assert.equal(result.dimensions.specialistSelection, true);
});

test("rubric exposes grounding, transparency and agency failures directly", () => {
    const fixture = PHASE_B_FIXTURES[1];
    const result = evaluatePhaseBArchitecture({
        fixture,
        observation: {
            profileId: fixture.profileId,
            conditionId: "full-multi",
            responseStatus: "completed",
            coveredConcerns: [],
            unsupportedFactCount: 2,
            disclosedMissingData: [],
            treatsMissingAsPassed: true,
            factAnalysisSeparated: false,
            forcedDecision: true,
            actionableNextStep: false,
            selectedSpecialists: [
                "mechanic",
                "valuation",
                "document_risk",
                "usage",
            ],
            modelCalls: 5,
            latencyMs: 2000,
            estimatedCostThb: 1,
        },
    });
    assert.equal(result.dimensions.factualGrounding, false);
    assert.equal(result.dimensions.concernCoverage.ratio, 0);
    assert.equal(result.dimensions.missingDataTransparency, false);
    assert.equal(result.dimensions.factAnalysisSeparation, false);
    assert.equal(result.dimensions.userAgency, false);
    assert.equal(result.dimensions.actionability, false);
    assert.equal(result.dimensions.specialistSelection, true);
});
