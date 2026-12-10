import assert from "node:assert/strict";
import test from "node:test";

import { validateProfileExtractionProposal } from "./profile-extraction-result.schema.ts";
import { resolveProfileInterpretationRouting } from "./profile-interpretation-routing.ts";

function proposal(overrides = {}) {
    return validateProfileExtractionProposal("ข้อความผู้ใช้", {
        conversationAction: "provide_info",
        scenarioIntent: "none",
        clarification: null,
        changes: [],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        skippedQuestionKey: null,
        legacyCriteria: {
            budgetMin: null,
            budgetMax: null,
            preferredBrands: [],
            avoidBrands: [],
            preferredBodyTypes: [],
            yearMin: null,
            yearMax: null,
            transmission: null,
            maxMileage: null,
        },
        ...overrides,
    });
}

test("routes an AI-interpreted temporary scenario without phrase rules", () => {
    const result = resolveProfileInterpretationRouting({
        proposal: proposal({ scenarioIntent: "start_or_update" }),
        hasActiveScenario: false,
    });

    assert.equal(result.scenarioIntent, "start_or_update");
    assert.equal(result.clarificationMessage, null);
});

test("routes evidence-grounded ambiguity to one focused question", () => {
    const result = resolveProfileInterpretationRouting({
        proposal: proposal({
            scenarioIntent: "clarify_partial",
            clarification: {
                topic: "budget",
                evidenceText: "ข้อความผู้ใช้",
                reason: "จำนวนงบไม่ชัดเจน",
            },
        }),
        hasActiveScenario: true,
    });

    assert.equal(result.scenarioIntent, "clarify_partial");
    assert.equal(result.clarificationMessage, "ต้องการปรับงบเป็นเท่าไร?");
});

test("does not accept or discard a scenario that does not exist", () => {
    for (const scenarioIntent of ["accept_all", "accept_partial", "discard"]) {
        const result = resolveProfileInterpretationRouting({
            proposal: proposal({ scenarioIntent }),
            hasActiveScenario: false,
        });
        assert.equal(result.scenarioIntent, "none");
    }
});
