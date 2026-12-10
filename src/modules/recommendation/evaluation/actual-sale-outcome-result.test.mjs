import assert from "node:assert/strict";
import test from "node:test";

import {
    ACTUAL_SALE_OUTCOME_RESULT,
} from "./actual-sale-outcome-result.ts";

test("records only A and B as sold with eligible chronology", () => {
    const [caseA, caseB, caseC, caseD] =
        ACTUAL_SALE_OUTCOME_RESULT.items;
    assert.deepEqual(
        [caseA.sold, caseB.sold, caseC.sold, caseD.sold],
        [true, true, false, false]
    );
    assert.deepEqual(
        [caseA.chronology, caseB.chronology],
        ["eligible", "eligible"]
    );
});

test("keeps C and D as distinct controls", () => {
    const [, , caseC, caseD] = ACTUAL_SALE_OUTCOME_RESULT.items;
    assert.deepEqual(
        { found: caseC.found, sold: caseC.sold },
        { found: true, sold: false }
    );
    assert.deepEqual(
        {
            found: caseD.found,
            sold: caseD.sold,
            evidenceAt: caseD.evidenceAt,
            chronology: caseD.chronology,
        },
        {
            found: false,
            sold: false,
            evidenceAt: null,
            chronology: "not_sold",
        }
    );
});
