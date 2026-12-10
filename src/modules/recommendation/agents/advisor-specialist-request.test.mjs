import assert from "node:assert/strict";
import test from "node:test";

import { advisorSpecialistOperation } from "./advisor-specialist-request.ts";

test("an unrequested specialist is added to the existing advisor report", () => {
    assert.equal(
        advisorSpecialistOperation({ reportId: "report-1" }),
        "add_specialist"
    );
});

test("a failed specialist is retried without creating a new report", () => {
    assert.equal(
        advisorSpecialistOperation({ reportId: "report-1", retry: true }),
        "retry"
    );
});

test("a standalone specialist request remains an analysis", () => {
    assert.equal(advisorSpecialistOperation({}), "analyze");
});
