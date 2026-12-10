import assert from "node:assert/strict";
import test from "node:test";

import {
    ACTUAL_SALE_EVENT_EVIDENCE,
    validateActualSaleEventEvidence,
} from "./actual-sale-event-evidence.ts";

test("links A-C to the captured baseline in chronological order", () => {
    assert.deepEqual(validateActualSaleEventEvidence(
        ACTUAL_SALE_EVENT_EVIDENCE
    ), {
        valid: true,
        issues: [],
        eventCount: 6,
    });
});

test("keeps booking exclusive to case A", () => {
    const [caseA, caseB, caseC] = ACTUAL_SALE_EVENT_EVIDENCE.cases;
    assert.deepEqual(
        caseA.events.map((event) => event.type),
        ["presented", "interested", "booked"]
    );
    assert.deepEqual(
        caseB.events.map((event) => event.type),
        ["presented", "interested"]
    );
    assert.deepEqual(
        caseC.events.map((event) => event.type),
        ["presented"]
    );
});

test("rejects a cohort carId that differs from the captured baseline", () => {
    const changed = structuredClone(ACTUAL_SALE_EVENT_EVIDENCE);
    changed.cases[0].carId = "wrong-car";
    const validation = validateActualSaleEventEvidence(changed);
    assert.equal(validation.valid, false);
    assert.match(validation.issues[0], /carId/);
});
