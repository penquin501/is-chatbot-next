import assert from "node:assert/strict";
import test from "node:test";

import { buildRagContext } from "./message-rag-context.ts";

function hit(content, metadata, score = 0.9) {
    return { content, metadata, score };
}

test("retrieves only the active cycle after a reset", async () => {
    const calls = [];
    const context = await buildRagContext(
        {
            query: "อยากได้รถกระบะ",
            sessionId: "session-1",
            cycleId: "cycle-new",
            allowLegacyWithoutCycleId: false,
        },
        {
            search: async (_query, options) => {
                calls.push(options);
                return [
                    hit("อยากได้รถกระบะ", {
                        sessionId: "session-1",
                        cycleId: "cycle-new",
                        role: "user",
                    }),
                ];
            },
        }
    );

    assert.deepEqual(calls, [
        {
            k: 3,
            filter: {
                sessionId: "session-1",
                cycleId: "cycle-new",
            },
        },
    ]);
    assert.match(context, /อยากได้รถกระบะ/);
});

test("allows cycle-less legacy embeddings only before the first reset", async () => {
    const calls = [];
    const context = await buildRagContext(
        {
            query: "รถครอบครัว",
            sessionId: "session-1",
            cycleId: "cycle-first",
            allowLegacyWithoutCycleId: true,
            k: 2,
        },
        {
            search: async (_query, options) => {
                calls.push(options);
                if ("cycleId" in options.filter) return [];
                return [
                    hit("ข้อความ legacy", {
                        sessionId: "session-1",
                        role: "user",
                    }),
                    hit("ข้อความจากรอบอื่น", {
                        sessionId: "session-1",
                        cycleId: "cycle-old",
                        role: "user",
                    }),
                ];
            },
        }
    );

    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], {
        k: 6,
        filter: { sessionId: "session-1" },
    });
    assert.match(context, /ข้อความ legacy/);
    assert.doesNotMatch(context, /ข้อความจากรอบอื่น/);
});

test("deduplicates current and legacy hits and respects the result limit", async () => {
    const duplicate = hit("ข้อมูลเดียวกัน", {
        sessionId: "session-1",
        role: "user",
    });
    const context = await buildRagContext(
        {
            query: "ข้อมูล",
            sessionId: "session-1",
            cycleId: "cycle-first",
            allowLegacyWithoutCycleId: true,
            k: 1,
        },
        {
            search: async (_query, options) =>
                "cycleId" in options.filter
                    ? [
                          hit("ข้อมูลเดียวกัน", {
                              sessionId: "session-1",
                              cycleId: "cycle-first",
                              role: "user",
                          }),
                      ]
                    : [duplicate],
        }
    );

    assert.equal(context.split("\n").length, 1);
});

test("returns an empty context when retrieval has no hits", async () => {
    const context = await buildRagContext(
        {
            query: "ข้อมูล",
            sessionId: "session-1",
            cycleId: "cycle-current",
            allowLegacyWithoutCycleId: false,
        },
        { search: async () => [] }
    );

    assert.equal(context, "");
});
