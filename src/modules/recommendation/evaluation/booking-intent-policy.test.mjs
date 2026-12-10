import assert from "node:assert/strict";
import test from "node:test";

import {
    BOOKING_INTENT_CONTRACT_VERSION,
    BOOKING_INTENT_REBOOKING_FIXTURE,
} from "./booking-intent-contract.ts";
import {
    validateBookingEventSequence,
    validateBookingIntentProposal,
} from "./booking-intent-policy.ts";

function exposure() {
    return {
        exposureId: "exposure-latest",
        cycleId: "cycle-1",
        shownAt: "2026-07-30T00:00:00.000Z",
        eligible: true,
        candidates: [
            {
                vehicleId: "car-1",
                displayedRank: 1,
                mustHaveChecks: [
                    { key: "budget", status: "pass", evidence: "ราคา 500,000 บาท" },
                ],
                criticalFacts: [
                    { key: "mileage", status: "known", evidence: "40,000 กม." },
                ],
                preferenceEvidence: ["brand"],
            },
            {
                vehicleId: "car-2",
                displayedRank: 2,
                mustHaveChecks: [
                    { key: "budget", status: "pass", evidence: "ราคา 550,000 บาท" },
                ],
                criticalFacts: [
                    { key: "mileage", status: "known", evidence: "50,000 กม." },
                ],
                preferenceEvidence: ["year"],
            },
        ],
    };
}

function proposal() {
    return {
        contractVersion: BOOKING_INTENT_CONTRACT_VERSION,
        profileId: "SP-S-01",
        conditionId: "current-profile",
        exposureId: "exposure-latest",
        decisions: [
            {
                vehicleId: "car-1",
                decision: "booked",
                evidenceKeys: ["budget", "mileage", "brand"],
                rationale: "ผ่านเงื่อนไขที่ต้องมีและมีข้อมูลสำคัญครบ",
            },
            {
                vehicleId: "car-2",
                decision: "interested",
                evidenceKeys: ["budget", "year"],
                rationale: "เป็นทางเลือกที่ยังต้องเปรียบเทียบ",
            },
        ],
    };
}

test("accepts evidence-based decisions without a fixed score", () => {
    const result = validateBookingIntentProposal({
        proposal: proposal(),
        exposure: exposure(),
        latestEligibleExposureId: "exposure-latest",
    });
    assert.equal(result.accepted, true);
    assert.equal("score" in result, false);
    assert.equal("threshold" in result, false);
});

test("requires every candidate in the same exposure", () => {
    const input = proposal();
    input.decisions.pop();
    const result = validateBookingIntentProposal({
        proposal: input,
        exposure: exposure(),
        latestEligibleExposureId: "exposure-latest",
    });
    assert.equal(result.accepted, false);
    assert.ok(
        result.issues.some((item) => item.code === "candidate_set_mismatch")
    );
});

test("rejects booking when must-haves fail or critical facts are missing", () => {
    const candidateExposure = exposure();
    candidateExposure.candidates[0].mustHaveChecks[0].status = "fail";
    candidateExposure.candidates[0].criticalFacts[0].status = "missing";
    const result = validateBookingIntentProposal({
        proposal: proposal(),
        exposure: candidateExposure,
        latestEligibleExposureId: "exposure-latest",
    });
    assert.equal(result.accepted, false);
    assert.deepEqual(
        result.issues.map((item) => item.code),
        ["must_have_not_passed", "critical_fact_missing"]
    );
});

test("rejects invented evidence and stale attribution", () => {
    const input = proposal();
    input.decisions[0].evidenceKeys = ["invented"];
    const result = validateBookingIntentProposal({
        proposal: input,
        exposure: exposure(),
        latestEligibleExposureId: "newer-exposure",
    });
    assert.equal(result.accepted, false);
    assert.deepEqual(
        result.issues.map((item) => item.code),
        ["stale_exposure", "evidence_not_found"]
    );
});

test("accepts chronological booking, cancellation and rebooking", () => {
    const result = validateBookingEventSequence(
        BOOKING_INTENT_REBOOKING_FIXTURE.events.map((item) => ({ ...item }))
    );
    assert.deepEqual(result, {
        valid: true,
        active: true,
        issues: [],
    });
});

test("rejects duplicate booking and cancellation without an active booking", () => {
    const duplicate = validateBookingEventSequence([
        { action: "booked", occurredAt: "2026-07-30T01:00:00.000Z" },
        { action: "booked", occurredAt: "2026-07-30T01:01:00.000Z" },
    ]);
    assert.equal(duplicate.valid, false);

    const invalidCancellation = validateBookingEventSequence([
        { action: "cancelled", occurredAt: "2026-07-30T01:00:00.000Z" },
    ]);
    assert.equal(invalidCancellation.valid, false);
});

