import assert from "node:assert/strict";
import test from "node:test";

import {
    EVIDENCE_LABELS,
    PROJECT_EVIDENCE_REGISTRY,
    findProjectEvidenceEntry,
} from "./project-evidence-registry.ts";

test("publishes one chronological entry for WP1 through WP6", () => {
    assert.deepEqual(
        PROJECT_EVIDENCE_REGISTRY.entries.map((entry) => entry.id),
        ["wp1", "wp2", "wp3", "wp4", "wp5", "wp6"]
    );
    assert.deepEqual(
        PROJECT_EVIDENCE_REGISTRY.entries.map((entry) => entry.sequence),
        [1, 2, 3, 4, 5, 6]
    );
});

test("uses only the four approved evidence labels", () => {
    const labels = new Set(
        PROJECT_EVIDENCE_REGISTRY.entries.flatMap((entry) =>
            entry.evidence.map((item) => item.label)
        )
    );
    assert.deepEqual([...labels].sort(), [...EVIDENCE_LABELS].sort());
});

test("keeps routes internal and work-package ids unique", () => {
    const entries = PROJECT_EVIDENCE_REGISTRY.entries;
    assert.equal(new Set(entries.map((entry) => entry.id)).size, entries.length);
    for (const entry of entries) {
        assert.equal(entry.detailRoute, `/evaluation/evidence/${entry.id}`);
        assert.ok(entry.relatedRoutes.every((route) => route.href.startsWith("/")));
    }
});

test("marks simulated booking and actual sale limitations explicitly", () => {
    const wp5 = findProjectEvidenceEntry("wp5");
    assert.ok(wp5);
    const booking = wp5.evidence.find(
        (item) => item.id === "wp5-booking-result"
    );
    const sale = wp5.evidence.find((item) => item.id === "wp5-actual-sale");
    assert.equal(booking?.label, "experiment_result");
    assert.match(booking?.summary ?? "", /ไม่ใช่ยอดขายจริง/);
    assert.equal(sale?.label, "experiment_result");
    assert.match(sale?.summary ?? "", /ไม่ใช่ Verified User Purchase/);
    assert.match(sale?.summary ?? "", /A\/B เป็น sold/);
});

test("keeps completed WP6 separate from optional rehearsal evidence", () => {
    const wp6 = findProjectEvidenceEntry("wp6");
    assert.ok(wp6);
    const defense = wp6.evidence.find((item) => item.id === "wp6-defense");
    const rehearsal = wp6.evidence.find(
        (item) => item.id === "wp6-rehearsal"
    );
    assert.equal(defense?.label, "implemented");
    assert.match(defense?.summary ?? "", /Defense Q&A/);
    assert.equal(rehearsal?.label, "pending_limited");
    assert.match(rehearsal?.summary ?? "", /ไม่ใช่ Done Criteria/);
    assert.equal(wp6.status, "done");
});

test("does not expose prompt, response, secret or conversation fields", () => {
    const serialized = JSON.stringify(PROJECT_EVIDENCE_REGISTRY).toLowerCase();
    for (const forbidden of [
        '"prompt":',
        '"response":',
        '"secret":',
        '"apiKey":'.toLowerCase(),
        '"conversation":',
        '"email":',
        '"phone":',
    ]) {
        assert.equal(serialized.includes(forbidden), false);
    }
});
