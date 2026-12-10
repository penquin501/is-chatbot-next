import test from "node:test";
import assert from "node:assert/strict";
import { evaluateResearchEvidence, researchCaseRegistry } from "./research-evidence-registry.ts";

test("registers all RC-01 through RC-35", () => {
    const registry = researchCaseRegistry();
    assert.equal(registry.length, 35);
    assert.equal(registry[0].id, "RC-01");
    assert.equal(registry.at(-1)?.id, "RC-35");
});

test("blocks a claim when denominator or source is missing", () => {
    const item = researchCaseRegistry().find((entry) => entry.id === "RC-10");
    assert.ok(item);
    const result = evaluateResearchEvidence({
        researchCase: item,
        recordCount: 2,
        hasDenominator: false,
        hasSource: true,
        hasLimitation: true,
    });
    assert.equal(result.status, "insufficient");
    assert.deepEqual(result.missingEvidence, ["denominator"]);
});
