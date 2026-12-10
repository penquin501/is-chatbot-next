import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    bookingCandidateLabel,
    classifyNaturalLanguageBooking,
    pendingBookingRequestFor,
    resolveBookingTarget,
} from "./natural-language-booking.ts";

function profileWithCandidates(count = 2) {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-1";
    profile.activeCycle.searchSnapshots = [{
        searchId: "search-1",
        cycleId: "cycle-1",
        searchedAt: "2026-11-16T00:00:00.000Z",
        filteringRuleVersion: "test",
        requestBody: {},
        rawCandidateCount: count,
        candidates: Array.from({ length: count }, (_, index) => ({
            vehicleId: `car-${index + 1}`,
            status: "eligible",
            facts: {
                carId: `car-${index + 1}`,
                title: index === 0 ? "HONDA CITY" : "TOYOTA YARIS",
                price: index === 0 ? 399000 : 429000,
                year: 2020,
                mileageKm: 40000,
                bodyType: "sedan",
                brand: index === 0 ? "HONDA" : "TOYOTA",
                model: null,
                fuel: null,
                transmission: "auto",
                features: [],
                highlights: [],
            },
            decisions: [],
        })),
        rankings: [{
            rankingRevision: 1,
            rankedAt: "2026-11-16T00:00:00.000Z",
            scoringRuleVersion: "test",
            weightSnapshot: {
                mode: "equal_weight",
                weights: [],
                unsupportedFactors: [],
                fallbackReason: null,
                modelMetadata: {
                    provider: "test",
                    model: "test",
                    promptVersion: "test",
                },
            },
            candidateScores: Array.from({ length: count }, (_, index) => ({
                vehicleId: `car-${index + 1}`,
                rank: index + 1,
                previousRank: null,
                totalScore: 1,
                rankingStatus: "ranked",
                factorScores: [],
                missingFactors: [],
            })),
        }],
    }];
    return profile;
}

test("routes booking text through request, confirmation and cancellation states", () => {
    assert.equal(
        classifyNaturalLanguageBooking("ขอจองรถเลยได้ไหม", null).kind,
        "request"
    );
    const pending = {
        vehicleId: "car-1",
        searchId: "search-1",
        cycleId: "cycle-1",
        requestedAt: "now",
    };
    assert.equal(classifyNaturalLanguageBooking("ยืนยัน", pending).kind, "confirm");
    assert.equal(
        classifyNaturalLanguageBooking("ไม่จองแล้ว", pending).kind,
        "cancel"
    );
    assert.equal(
        classifyNaturalLanguageBooking("คันแรก", {
            vehicleId: null,
            searchId: "search-1",
            cycleId: "cycle-1",
            requestedAt: "now",
        }).kind,
        "request"
    );
    assert.equal(
        classifyNaturalLanguageBooking("ยืนยัน", {
            vehicleId: null,
            searchId: "search-1",
            cycleId: "cycle-1",
            requestedAt: "now",
        }).kind,
        "confirm"
    );
});

test("resolves an explicit ranked vehicle and refuses an ambiguous request", () => {
    const profile = profileWithCandidates();
    const first = resolveBookingTarget(profile, "ขอจองคันแรก");
    assert.equal(first.kind, "target");
    assert.equal(first.candidate.vehicleId, "car-1");

    const ambiguous = resolveBookingTarget(profile, "ขอจองรถเลยได้ไหม");
    assert.equal(ambiguous.kind, "ambiguous");
});

test("uses the only presented vehicle when the session has one candidate", () => {
    const profile = profileWithCandidates(1);
    const result = resolveBookingTarget(profile, "ขอจองรถเลยได้ไหม");
    assert.equal(result.kind, "target");
    assert.equal(
        bookingCandidateLabel(result.candidate),
        "HONDA CITY ราคา 399,000 บาท"
    );
    assert.deepEqual(
        pendingBookingRequestFor({
            profile,
            candidate: result.candidate,
            requestedAt: "2026-11-16T00:00:00.000Z",
        }),
        {
            vehicleId: "car-1",
            searchId: "search-1",
            cycleId: "cycle-1",
            requestedAt: "2026-11-16T00:00:00.000Z",
        }
    );
});
