import assert from "node:assert/strict";
import test from "node:test";

import {
    buildPhaseASchedule,
    phaseABatchFromEnvironment,
} from "./phase-a-full-run.ts";
import { phaseAScenarioFixture } from "./phase-a-scenario-fixtures.ts";
import {
    assertionsFromClarification,
    buildPilotClarificationEvidence,
    enforcePilotClarificationTarget,
} from "./phase-a-pilot.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";

test("full Phase A schedule covers 24 profiles by 3 providers exactly once", () => {
    const schedule = buildPhaseASchedule();
    assert.equal(schedule.length, 72);
    assert.equal(new Set(schedule.map((run) => run.checkpointFile)).size, 72);
    for (const batch of [1, 2, 3]) {
        const runs = schedule.filter((run) => run.batch === batch);
        assert.equal(runs.length, 24);
        assert.equal(new Set(runs.map((run) => run.profileId)).size, 8);
    }
});

test("provider order rotates deterministically across profiles", () => {
    const schedule = buildPhaseASchedule();
    assert.deepEqual(
        schedule.slice(0, 6).map((run) => run.condition.id),
        [
            "openai-luna",
            "claude-sonnet",
            "openrouter-qwen",
            "claude-sonnet",
            "openrouter-qwen",
            "openai-luna",
        ]
    );
});

test("returning scenarios receive deterministic state without changing dataset", () => {
    assert.equal(phaseAScenarioFixture("SP-S-01"), undefined);
    assert.equal(phaseAScenarioFixture("SP-R-01")?.budgetMax, 600_000);
    assert.equal(
        phaseAScenarioFixture("SP-R-01")?.activeCycle.informationStatus,
        "sufficient"
    );
    assert.equal(phaseAScenarioFixture("SP-R-02")?.wishlist.length, 3);
    assert.equal(phaseAScenarioFixture("SP-R-03")?.bookings[0]?.status, "booked");
    assert.equal(
        phaseAScenarioFixture("SP-R-03")?.activeCycle.status,
        "completed"
    );
});

test("batch selector accepts only the approved values", () => {
    assert.equal(phaseABatchFromEnvironment(undefined), "all");
    assert.equal(phaseABatchFromEnvironment("2"), 2);
    assert.throws(() => phaseABatchFromEnvironment("4"));
});

test("clarification contract falls back to the locked target question", () => {
    const complex = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (profile) => profile.id === "SP-C-01"
    );
    const ambiguous = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (profile) => profile.id === "SP-A-04"
    );
    assert.equal(
        enforcePilotClarificationTarget(complex, "อยากได้ SUV หรือ MPV ไหมครับ?"),
        "ต้องการรถกี่ที่นั่งเป็นพิเศษหรือไม่"
    );
    assert.equal(
        enforcePilotClarificationTarget(ambiguous, "งบประมาณประมาณเท่าไหร่ครับ?"),
        "เลขไมล์สำคัญกว่าราคาหรือปัจจัยใด"
    );
    assert.equal(
        buildPilotClarificationEvidence(
            ambiguous,
            0,
            "อยากให้เทียบความสำคัญของเลขไมล์กับอะไรเป็นหลักครับ—ราคา สภาพรถ หรือปีรถ?"
        ).rawTargetSupported,
        true
    );

    const confirmation = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (profile) => profile.id === "SP-H-03"
    );
    assert.deepEqual(
        assertionsFromClarification(confirmation, [
            "ต้องการเปลี่ยนการค้นหาทั้งหมดเป็น Toyota ใช่หรือไม่",
        ]),
        ["new search confirmation"]
    );
});

test("clarification evidence attributes raw model question versus fallback", () => {
    const complex = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (profile) => profile.id === "SP-C-01"
    );
    const supported = buildPilotClarificationEvidence(
        complex,
        0,
        "ปกติต้องนั่งกันกี่คนเวลาไปต่างจังหวัดครับ"
    );
    assert.equal(supported.rawTargetSupported, true);
    assert.equal(supported.fallbackApplied, false);
    assert.equal(supported.finalQuestion, supported.rawModelQuestion);

    const unsupported = buildPilotClarificationEvidence(
        complex,
        0,
        "ต้องการรถ 7-8 ที่นั่งใช่ไหมครับ"
    );
    assert.equal(unsupported.rawTargetSupported, false);
    assert.equal(unsupported.fallbackApplied, true);
    assert.equal(
        unsupported.finalQuestion,
        "ต้องการรถกี่ที่นั่งเป็นพิเศษหรือไม่"
    );
});
