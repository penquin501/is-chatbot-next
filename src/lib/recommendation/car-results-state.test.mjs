import assert from "node:assert/strict";
import test from "node:test";

import {
    INITIAL_CAR_RESULTS_STATE,
    beginCarSearch,
    reduceCarResultsEvent,
} from "./car-results-state.ts";

const presentation = (revision, status = "ready") => ({
    searchId: "search-1",
    rankingRevision: revision,
    ruleVersion: "test",
    status,
    items: [],
});

test("moves to searching without discarding the previous result", () => {
    const current = reduceCarResultsEvent(INITIAL_CAR_RESULTS_STATE, {
        type: "car-search",
        searchId: "search-1",
        presentation: presentation(1),
    });
    const next = beginCarSearch(current);

    assert.equal(next.status, "searching");
    assert.equal(next.presentation.rankingRevision, 1);
});

test("replaces the same search instead of creating duplicate result sets", () => {
    const first = reduceCarResultsEvent(INITIAL_CAR_RESULTS_STATE, {
        type: "car-search",
        searchId: "search-1",
        presentation: presentation(1),
    });
    const reranked = reduceCarResultsEvent(first, {
        type: "car-ranking",
        searchId: "search-1",
        presentation: presentation(2),
    });

    assert.equal(reranked.searchId, "search-1");
    assert.equal(reranked.presentation.rankingRevision, 2);
});

test("ignores stale ranking revisions", () => {
    const current = {
        status: "ready",
        searchId: "search-1",
        presentation: presentation(3),
        error: null,
    };
    const next = reduceCarResultsEvent(current, {
        type: "car-ranking",
        searchId: "search-1",
        presentation: presentation(2),
    });

    assert.equal(next, current);
});

test("does not apply a ranking event to a different search id", () => {
    const current = {
        status: "ready",
        searchId: "search-1",
        presentation: presentation(1),
        error: null,
    };
    const next = reduceCarResultsEvent(current, {
        type: "car-ranking",
        searchId: "search-2",
        presentation: { ...presentation(2), searchId: "search-2" },
    });

    assert.equal(next, current);
});

test("represents empty and error states explicitly", () => {
    const empty = reduceCarResultsEvent(INITIAL_CAR_RESULTS_STATE, {
        type: "car-search",
        searchId: "search-1",
        presentation: presentation(1, "empty"),
    });
    const failed = reduceCarResultsEvent(empty, {
        type: "car-search-error",
        error: "unavailable",
    });

    assert.equal(empty.status, "empty");
    assert.equal(failed.status, "error");
});

test("clears displayed results only after a successful reset event", () => {
    const ready = reduceCarResultsEvent(INITIAL_CAR_RESULTS_STATE, {
        type: "car-search",
        searchId: "search-1",
        presentation: presentation(1),
    });

    assert.deepEqual(
        reduceCarResultsEvent(ready, { type: "recommendation-reset" }),
        INITIAL_CAR_RESULTS_STATE
    );
});
