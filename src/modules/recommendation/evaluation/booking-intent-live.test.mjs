import assert from "node:assert/strict";
import test from "node:test";

import {
    BOOKING_INTENT_CONTRACT_VERSION,
} from "./booking-intent-contract.ts";
import {
    executeBookingIntentLiveCall,
    parseBookingIntentLiveOutput,
} from "./booking-intent-live.ts";
import {
    buildBookingIntentSchedule,
} from "./booking-intent-runner.ts";

function output(run) {
    return {
        contractVersion: BOOKING_INTENT_CONTRACT_VERSION,
        profileId: run.profileId,
        conditionId: run.conditionId,
        exposureId: run.exposure.exposureId,
        decisions: run.exposure.candidates.map((candidate, index) => ({
            vehicleId: candidate.vehicleId,
            decision: index === 0 ? "booked" : index === 1
                ? "interested"
                : "not_interested",
            evidenceKeys: [
                candidate.mustHaveChecks[0].key,
                candidate.criticalFacts[0].key,
            ],
            rationale: "ใช้ข้อมูลเงื่อนไขและความครบถ้วนของข้อมูลรถ",
        })),
    };
}

test("parses strict live JSON with fenced output support", () => {
    const run = buildBookingIntentSchedule()[0];
    const parsed = parseBookingIntentLiveOutput(
        `\`\`\`json\n${JSON.stringify(output(run))}\n\`\`\``
    );
    assert.equal(parsed.decisions.length, 3);
    assert.throws(
        () =>
            parseBookingIntentLiveOutput(
                JSON.stringify({ ...output(run), extra: true })
            ),
        /unrecognized_keys/
    );

    const missingDecision = output(run);
    delete missingDecision.decisions[0].decision;
    assert.throws(
        () => parseBookingIntentLiveOutput(JSON.stringify(missingDecision)),
        /decision/
    );
});

test("accepts a policy-compliant live proposal", async () => {
    const run = buildBookingIntentSchedule()[0];
    const result = await executeBookingIntentLiveCall({
        run,
        model: {
            async invoke() {
                return { content: JSON.stringify(output(run)) };
            },
            async stream() {
                throw new Error("unused");
            },
        },
    });
    assert.equal(result.status, "completed");
    assert.equal(result.rawOutput.policy.accepted, true);
});

test("keeps policy violations as quality failures without hiding output", async () => {
    const run = buildBookingIntentSchedule()[0];
    const invalid = output(run);
    invalid.decisions[1].decision = "booked";
    const result = await executeBookingIntentLiveCall({
        run,
        model: {
            async invoke() {
                return { content: JSON.stringify(invalid) };
            },
            async stream() {
                throw new Error("unused");
            },
        },
    });
    assert.equal(result.status, "quality_failure");
    assert.equal(result.rawOutput.policy.accepted, false);
    assert.ok(
        result.rawOutput.policy.issues.some(
            (item) => item.code === "critical_fact_missing"
        )
    );
});
