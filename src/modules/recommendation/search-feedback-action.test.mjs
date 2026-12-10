import assert from "node:assert/strict";
import test from "node:test";

import {
    parseRejectAllSearchInteraction,
    profileContainsSearch,
    REJECT_ALL_SEARCH_FOLLOW_UP,
    isLatestPresentationForSearch,
} from "./search-feedback-action.ts";
import { adaptRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";

test("parses only a complete reject-all search interaction", () => {
    assert.deepEqual(
        parseRejectAllSearchInteraction({
            type: "reject_all_search",
            searchId: " search-1 ",
        }),
        { type: "reject_all_search", searchId: "search-1" }
    );
    assert.equal(parseRejectAllSearchInteraction(null), null);
    assert.equal(
        parseRejectAllSearchInteraction({
            type: "reject_all_search",
            searchId: "",
        }),
        null
    );
    assert.equal(
        parseRejectAllSearchInteraction({ type: "another_action", searchId: "s" }),
        null
    );
});

test("finds searches in the active cycle and archived cycles", () => {
    const activeSnapshot = { searchId: "active-search" };
    const archivedSnapshot = { searchId: "archived-search" };
    const profile = adaptRecommendationProfile({});
    profile.activeCycle.searchSnapshots = [activeSnapshot];
    profile.cycleHistory = [
        {
            cycle: {
                ...structuredClone(adaptRecommendationProfile({}).activeCycle),
                searchSnapshots: [archivedSnapshot],
            },
        },
    ];

    assert.equal(profileContainsSearch(profile, "active-search"), true);
    assert.equal(profileContainsSearch(profile, "archived-search"), true);
    assert.equal(profileContainsSearch(profile, "missing-search"), false);
});

test("follow-up asks one focused question", () => {
    assert.equal((REJECT_ALL_SEARCH_FOLLOW_UP.match(/\?/g) ?? []).length, 0);
    assert.match(REJECT_ALL_SEARCH_FOLLOW_UP, /ราคา หรือเรื่องตัวรถ/);
});

test("only the latest presentation for each search is actionable", () => {
    const events = [
        { id: "search-1:revision-0", searchId: "search-1" },
        { id: "search-2:revision-0", searchId: "search-2" },
        { id: "search-1:revision-1", searchId: "search-1" },
    ];
    assert.equal(isLatestPresentationForSearch(events, events[0]), false);
    assert.equal(isLatestPresentationForSearch(events, events[1]), true);
    assert.equal(isLatestPresentationForSearch(events, events[2]), true);
});
