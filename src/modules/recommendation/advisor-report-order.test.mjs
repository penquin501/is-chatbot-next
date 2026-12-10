import assert from "node:assert/strict";
import test from "node:test";

import {
    groupAdvisorReportsByMessage,
    sortAdvisorReports,
} from "./advisor-report-order.ts";

function report(reportId, createdAt) {
    return { reportId, createdAt };
}

test("sorts reports by timestamp and keeps insertion order for ties", () => {
    assert.deepEqual(
        sortAdvisorReports([
            report("later", "2026-07-28T10:05:00.000Z"),
            report("first-tie", "2026-07-28T10:01:00.000Z"),
            report("second-tie", "2026-07-28T10:01:00.000Z"),
        ]).map((item) => item.reportId),
        ["first-tie", "second-tie", "later"]
    );
});

test("anchors a report after the assistant response to its user request", () => {
    const grouped = groupAdvisorReportsByMessage({
        reports: [report("report-1", "2026-07-28T10:01:30.000Z")],
        messages: [
            {
                id: "user-1",
                role: "user",
                createdAt: "2026-07-28T10:01:00.000Z",
            },
            {
                id: "assistant-1",
                role: "assistant",
                createdAt: "2026-07-28T10:02:00.000Z",
            },
        ],
    });
    assert.deepEqual(
        grouped.byMessageId.get("assistant-1")?.map((item) => item.reportId),
        ["report-1"]
    );
    assert.deepEqual(grouped.unanchored, []);
});

test("keeps reports without a usable timestamp in a stable fallback group", () => {
    const grouped = groupAdvisorReportsByMessage({
        reports: [report("unknown", "not-a-date")],
        messages: [{ id: "m1", role: "user" }],
    });
    assert.deepEqual(
        grouped.unanchored.map((item) => item.reportId),
        ["unknown"]
    );
});
