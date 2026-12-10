import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import { searchCandidatesForCycle } from "./car-search.ts";
import { applyExtractionToRecommendationCycle } from "./recommendation-cycle.ts";
import { buildRecommendationPresentation } from "./recommendation-presentation.ts";
import { reduceProfileChangeEvents } from "./profile-event-reducer.ts";
import { validateProfileExtractionProposal } from "./profile-extraction-result.schema.ts";
import { processProfileUpdate } from "./profile-pipeline.ts";

const legacyCriteria = {
    budgetMin: null,
    budgetMax: 600000,
    preferredBrands: ["honda"],
    avoidBrands: [],
    preferredBodyTypes: ["sedan"],
    yearMin: null,
    yearMax: null,
    transmission: null,
    maxMileage: null,
};

const cars = [
    {
        carId: "civic-1",
        title: "Honda Civic 2021",
        price: 570000,
        year: 2021,
        mileageKm: 60000,
        bodyType: "sedan",
        brand: "Honda",
        model: "Civic",
        fuel: "petrol",
        transmission: "automatic",
        features: [],
        highlights: [],
    },
    {
        carId: "city-1",
        title: "Honda City 2022",
        price: 540000,
        year: 2022,
        mileageKm: 45000,
        bodyType: "sedan",
        brand: "Honda",
        model: "City",
        fuel: "petrol",
        transmission: "automatic",
        features: [],
        highlights: [],
    },
];

test("connects requirement, profile, search, ranking, presentation, and feedback", async () => {
    const message =
        "หาเลย งบไม่เกินหกแสน ชอบ Honda sedan เน้นราคาและเลขไมล์";
    const extraction = validateProfileExtractionProposal(message, {
        conversationAction: "search_now",
        changes: [
            {
                operation: "add",
                field: "budgetMax",
                previousValue: null,
                value: 600000,
                source: "explicit",
                evidenceText: "งบไม่เกินหกแสน",
                reason: "ผู้ใช้ระบุงบสูงสุด",
            },
            {
                operation: "add",
                field: "preferredBrands",
                previousValue: null,
                value: ["Honda"],
                source: "explicit",
                evidenceText: "ชอบ Honda",
                reason: "ผู้ใช้ระบุยี่ห้อ",
            },
            {
                operation: "add",
                field: "preferredBodyTypes",
                previousValue: null,
                value: ["sedan"],
                source: "explicit",
                evidenceText: "sedan",
                reason: "ผู้ใช้ระบุประเภทรถ",
            },
        ],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [
            {
                factor: "price",
                rawWeight: 0.6,
                importance: "primary",
                source: "explicit",
                evidenceText: "เน้นราคา",
                reason: "ราคาเป็นปัจจัยหลัก",
            },
            {
                factor: "mileage",
                rawWeight: 0.4,
                importance: "high",
                source: "explicit",
                evidenceText: "เลขไมล์",
                reason: "เลขไมล์เป็นอีกปัจจัย",
            },
        ],
        importanceResolution: "ranked",
        skippedQuestionKey: null,
        legacyCriteria,
    });

    const messageId = "message-1";
    const now = "2026-07-26T10:00:00.000Z";
    const initial = createDefaultRecommendationProfile();
    const eventProfile = reduceProfileChangeEvents(initial, extraction.changes, {
        messageId,
        now,
        model: "mock-extractor",
        promptVersion: "test",
    });
    const pipeline = await processProfileUpdate(
        eventProfile,
        legacyCriteria,
        { skipExplanation: true }
    );
    let profile = applyExtractionToRecommendationCycle(
        {
            ...pipeline.profile,
            longTermProfile: eventProfile.longTermProfile,
            activeCycle: eventProfile.activeCycle,
            cycleHistory: eventProfile.cycleHistory,
        },
        extraction,
        {
            messageId,
            now,
            createCycleId: () => "cycle-1",
            model: "mock-extractor",
            promptVersion: "test",
            isReady: pipeline.nextAction === "READY",
        }
    );

    const search = await searchCandidatesForCycle(
        { sessionId: "session-1", profile },
        {
            baseUrl: "https://cars.example",
            now: () => 1000,
            nowIso: () => now,
            createSearchId: () => "search-1",
            fetchImpl: async () =>
                new Response(JSON.stringify({ candidates: cars })),
        }
    );
    profile = search.profile;
    const presentation = buildRecommendationPresentation(search.snapshot);

    assert.equal(pipeline.nextAction, "READY");
    assert.equal(profile.activeCycle.preferences.length, 2);
    assert.equal(profile.activeCycle.searchSnapshots.length, 1);
    assert.equal(search.snapshot.rankings.length, 1);
    assert.equal(presentation.status, "ready");
    assert.equal(presentation.items.length, 2);
    assert.ok(
        search.snapshot.rankings[0].candidateScores.every(
            (candidate) =>
                candidate.totalScore === null ||
                (candidate.totalScore >= 0 && candidate.totalScore <= 1)
        )
    );

    const feedbackMessage = "ไม่ชอบ Civic คันนี้เพราะทรงไม่ถูกใจ";
    const feedback = validateProfileExtractionProposal(feedbackMessage, {
        conversationAction: "provide_info",
        changes: [
            {
                operation: "add",
                field: "appearanceFeedback",
                previousValue: null,
                value: {
                    vehicleId: "civic-1",
                    sentiment: "disliked",
                    reason: "ทรงไม่ถูกใจ",
                },
                source: "explicit",
                evidenceText: "ไม่ชอบ Civic คันนี้เพราะทรงไม่ถูกใจ",
                reason: "ผู้ใช้ประเมินรูปลักษณ์ด้วยตนเอง",
            },
        ],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [],
        importanceResolution: "not_applicable",
        skippedQuestionKey: null,
        legacyCriteria: {
            ...legacyCriteria,
            budgetMax: null,
            preferredBrands: [],
            preferredBodyTypes: [],
        },
    });
    const withFeedback = reduceProfileChangeEvents(
        profile,
        feedback.changes,
        {
            messageId: "message-2",
            now: "2026-07-26T10:01:00.000Z",
            model: "mock-extractor",
            promptVersion: "test",
        }
    );

    assert.deepEqual(withFeedback.activeCycle.appearanceFeedback, [
        {
            vehicleId: "civic-1",
            sentiment: "disliked",
            reason: "ทรงไม่ถูกใจ",
            status: "explicit",
            evidenceMessageIds: ["message-2"],
        },
    ]);
    assert.equal(withFeedback.activeCycle.revisions.at(-1).field, "appearanceFeedback");
    assert.equal(
        withFeedback.activeCycle.searchSnapshots[0].searchId,
        "search-1"
    );
});

test("rejects appearance feedback for a vehicle that was never presented", () => {
    const profile = createDefaultRecommendationProfile();
    profile.activeCycle.cycleId = "cycle-1";

    const result = reduceProfileChangeEvents(
        profile,
        [
            {
                operation: "add",
                field: "appearanceFeedback",
                previousValue: null,
                value: {
                    vehicleId: "invented-car",
                    sentiment: "liked",
                    reason: null,
                },
                source: "explicit",
                evidenceText: "ชอบคันนี้",
                reason: "test",
            },
        ],
        {
            messageId: "message-1",
            now: "2026-07-26T10:00:00.000Z",
            model: "mock-extractor",
            promptVersion: "test",
        }
    );

    assert.deepEqual(result.activeCycle.appearanceFeedback, []);
    assert.deepEqual(result.activeCycle.revisions, []);
});
