import test from "node:test";
import assert from "node:assert/strict";
import { buildBusinessEvidenceMap } from "./business-evidence.ts";
import { evidenceCsv } from "./business-dashboard-evidence.ts";

test("marks investment and sale claims insufficient without required evidence", () => {
    const map = buildBusinessEvidenceMap({
        hasEvents: true,
        hasPrice: true,
        hasVerifiedSale: false,
        hasCost: true,
        hasBaseline: false,
    });
    assert.equal(map.find((item) => item.id === "customer-demand")?.status, "supported");
    assert.equal(map.find((item) => item.id === "sale-outcome")?.status, "insufficient");
    assert.match(map.find((item) => item.id === "investment-value")?.missingEvidence.join(",") ?? "", /baseline/);
});

test("exports evidence records with stable columns and escaped values", () => {
    const csv = evidenceCsv([{
        eventId: 1,
        eventType: "vehicle_interested",
        vehicleId: "car,1",
        sessionId: "session-1",
        occurredAt: "2026-11-09T00:00:00.000Z",
        listedPrice: 500000,
        saleStatusId: 1,
        evidenceType: "live",
        metadata: {},
    }]);
    assert.match(csv, /eventId,eventType,vehicleId/);
    assert.match(csv, /"car,1"/);
    assert.match(csv, /"vehicle_interested"/);
});
