import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "./profile-types.ts";
import { resolveReturningSummary } from "./returning-summary.ts";

test("uses the canonical profile instead of a stale stored summary", () => {
    const profile = createDefaultRecommendationProfile();
    profile.budgetMax = 600000;
    profile.preferredBodyTypes = ["sedan"];
    profile.preferredBrands = ["toyota"];
    profile.yearMin = 2010;
    profile.transmission = "auto";
    profile.maxMileage = 40000;

    assert.equal(
        resolveReturningSummary(
            "งบไม่เกิน 700,000 บาท · SUV/MPV",
            profile
        ),
        "งบไม่เกิน 600,000 บาท · รถเก๋ง · สนใจ toyota · ปี 2010 ขึ้นไป · เกียร์ออโต้ · วิ่งไม่เกิน 40,000 กม."
    );
});

test("falls back to the stored summary when a profile is unavailable", () => {
    assert.equal(
        resolveReturningSummary("  งบไม่เกิน 500,000 บาท  ", null),
        "งบไม่เกิน 500,000 บาท"
    );
});
