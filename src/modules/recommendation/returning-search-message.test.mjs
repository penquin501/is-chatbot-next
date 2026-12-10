import assert from "node:assert/strict";
import test from "node:test";

import {
    isReturningSearchMessage,
    RETURNING_SEARCH_MESSAGES,
    selectReturningSearchMessage,
} from "./returning-search-message.ts";
import { isExplicitSearchWithCurrentProfile } from "./explicit-search-action.ts";

test("selects one neutral returning-search message stably per session", () => {
    const first = selectReturningSearchMessage("session-123");

    assert.ok(RETURNING_SEARCH_MESSAGES.includes(first));
    assert.equal(selectReturningSearchMessage("session-123"), first);
    assert.doesNotMatch(first, /ครับ|ค่ะ/);
});

test("makes all approved variants reachable across sessions", () => {
    const selected = new Set(
        Array.from({ length: 100 }, (_, index) =>
            selectReturningSearchMessage(`session-${index}`)
        )
    );

    assert.deepEqual(selected, new Set(RETURNING_SEARCH_MESSAGES));
});

test("treats every returning variant as a deterministic base-profile search", () => {
    for (const message of RETURNING_SEARCH_MESSAGES) {
        assert.equal(isReturningSearchMessage(message), true);
        assert.equal(isExplicitSearchWithCurrentProfile(message), true);
    }

    assert.equal(isReturningSearchMessage("อยากดูรถแบบอื่น"), false);
});
