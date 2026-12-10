import assert from "node:assert/strict";
import test from "node:test";

import { auditCarResults, TOP_CAR_COUNT } from "./car-results-audit.ts";

test("TC-83 contract: empty and error states expose no visible car cards", () => {
  for (const status of ["idle", "empty", "error"]) {
    assert.deepEqual(auditCarResults(status, 5), {
      totalItemCount: 5,
      visibleCardCount: 0,
      hasVisibleCards: false,
      hasMoreItems: false,
      moreItemCount: 0,
    });
  }
});

test("TC-83 contract: ready state exposes cards only when items exist", () => {
  assert.equal(auditCarResults("ready", 0).hasVisibleCards, false);
  assert.equal(auditCarResults("ready", 1).hasVisibleCards, true);
  assert.equal(auditCarResults("searching", 2).visibleCardCount, 2);
});

test("TC-86 contract: the more-items count uses the same total as the sheet", () => {
  const audit = auditCarResults("ready", TOP_CAR_COUNT + 2);

  assert.equal(audit.visibleCardCount, TOP_CAR_COUNT);
  assert.equal(audit.hasMoreItems, true);
  assert.equal(audit.moreItemCount, 5);
  assert.equal(audit.moreItemCount, audit.totalItemCount);
});

test("TC-86 contract: three or fewer items do not show a more-items count", () => {
  const audit = auditCarResults("ready", TOP_CAR_COUNT);

  assert.equal(audit.visibleCardCount, TOP_CAR_COUNT);
  assert.equal(audit.hasMoreItems, false);
  assert.equal(audit.moreItemCount, 0);
});
