import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    buildSearchProfile,
    searchCandidatesForCycle,
    searchCars,
    shouldSearchCars,
} from "./car-search.ts";

const candidate = {
    carId: "car-1",
    title: "Honda Civic",
    price: 550000,
    year: 2021,
    mileageKm: 65000,
    bodyType: "sedan",
    brand: "Honda",
    model: "Civic",
    fuel: "petrol",
    transmission: "automatic",
    location: "not persisted",
    dealerId: "not persisted",
    features: [],
    highlights: [],
};

function profile() {
    const value = createDefaultRecommendationProfile();
    value.budgetMax = 600000;
    value.preferredBrands = ["honda"];
    value.activeCycle.cycleId = "cycle-1";
    value.activeCycle.status = "ready";
    return value;
}

test("maps only supported search fields and never sends excluded personal data", () => {
    const mapped = buildSearchProfile(profile());

    // ยี่ห้อที่ลูกค้าระบุเอง → คัดเฉพาะยี่ห้อนั้น (requiredBrands) ไม่ใช่แค่ดันอันดับ
    assert.deepEqual(mapped, {
        budgetMax: 600000,
        requiredBrands: ["honda"],
    });
    assert.equal("preferredBrands" in mapped, false);
    assert.equal("location" in mapped, false);
    assert.equal("income" in mapped, false);
});

test("Wishlist ลดยี่ห้อเป็นเงื่อนไขหยวน → ไม่ส่งยี่ห้อไป API เลย", () => {
    const current = profile();
    current.preferredBodyTypes = ["mpv-suv"];
    current.activeCycle.wishlistSoftPreferenceFields = [
        "preferredBrands",
        "preferredBodyTypes",
    ];

    const mapped = buildSearchProfile(current);

    assert.deepEqual(mapped, {
        budgetMax: 600000,
    });
    // ห้ามส่ง preferredBrands แทน: วัดแล้วว่ามันดึงยี่ห้อนั้นขึ้นมาเต็มโควตา
    // (ขอ 100 ได้ TOYOTA 100/100 ทั้งที่กองเดิมมี TOYOTA 16/100) = กรองแข็งโดยพฤตินัย
    // ทำให้ไม่เกิดการเปิดกว้างตามเจตนาของฟีเจอร์ ส่วนความชอบยี่ห้อ
    // ตัวจัดอันดับฝั่งเราดูแลจาก profile.preferredBrands อยู่แล้ว
    assert.equal("preferredBrands" in mapped, false);
    assert.equal("requiredBrands" in mapped, false);
    assert.equal("preferredBodyTypes" in mapped, false);
});

test("ยี่ห้อที่ไม่เอา ส่งเป็น avoidBrands เสมอ ไม่ขึ้นกับสถานะหยวน", () => {
    const current = profile();
    current.avoidBrands = ["ford"];
    current.activeCycle.wishlistSoftPreferenceFields = ["preferredBrands"];

    const mapped = buildSearchProfile(current);

    assert.deepEqual(mapped, {
        budgetMax: 600000,
        avoidBrands: ["ford"],
    });
});

test("search trigger requires an explicit search-now action", () => {
    assert.equal(shouldSearchCars("search_now"), true);
    assert.equal(shouldSearchCars("provide_info"), false);
    assert.equal(shouldSearchCars("skip"), false);
    assert.equal(shouldSearchCars("no_change"), false);
});

test("calls the external Nest search endpoint directly with a deterministic request", async () => {
    let request = null;
    const result = await searchCars(
        { sessionId: "session-1", profile: profile(), limit: 12 },
        {
            baseUrl: "https://cars.example",
            now: () => 1000,
            fetchImpl: async (url, init) => {
                request = { url, init };
                return new Response(
                    JSON.stringify({
                        traceId: "external",
                        sessionId: "session-1",
                        candidates: [candidate],
                    }),
                    { status: 200 }
                );
            },
        }
    );

    assert.equal(request.url, "https://cars.example/api/public/cars/search");
    assert.equal(JSON.parse(request.init.body).traceId, "rec-session-1-1000");
    assert.equal(result.candidates.length, 1);
    assert.equal(result.requestBody.limit, 50);
});

test("creates and appends an auditable candidate snapshot", async () => {
    const current = profile();
    const result = await searchCandidatesForCycle(
        { sessionId: "session-1", profile: current },
        {
            baseUrl: "https://cars.example",
            now: () => 1000,
            nowIso: () => "2026-07-24T10:00:00.000Z",
            createSearchId: () => "search-1",
            fetchImpl: async () =>
                new Response(
                    JSON.stringify({
                        candidates: [candidate],
                    }),
                    { status: 200 }
                ),
        }
    );

    assert.equal(result.snapshot.searchId, "search-1");
    assert.equal(result.snapshot.cycleId, "cycle-1");
    assert.equal(result.snapshot.rawCandidateCount, 1);
    assert.equal(result.profile.activeCycle.searchSnapshots.length, 1);
    assert.equal(result.groups.eligible.length, 1);
    assert.equal(result.snapshot.rankings.length, 1);
    assert.equal(result.snapshot.rankings[0].rankingRevision, 1);
    assert.equal("location" in result.snapshot.candidates[0].facts, false);
});

test("rejects search without an active recommendation cycle", async () => {
    const current = createDefaultRecommendationProfile();

    await assert.rejects(
        () =>
            searchCandidatesForCycle(
                { sessionId: "session-1", profile: current },
                { fetchImpl: async () => new Response("{}") }
            ),
        /active recommendation cycle/
    );
});

test("keeps filtered candidates when ranking fails", async () => {
    const result = await searchCandidatesForCycle(
        { sessionId: "session-1", profile: profile() },
        {
            baseUrl: "https://cars.example",
            fetchImpl: async () =>
                new Response(JSON.stringify({ candidates: [candidate] })),
            ranker: () => {
                throw new Error("ranking unavailable");
            },
        }
    );

    assert.equal(result.groups.eligible.length, 1);
    assert.equal(result.snapshot.candidates.length, 1);
    assert.deepEqual(result.snapshot.rankings, []);
});

test("keeps the search result when dashboard event persistence fails", async () => {
    const result = await searchCandidatesForCycle(
        { sessionId: "session-1", profile: profile() },
        {
            baseUrl: "https://cars.example",
            fetchImpl: async () =>
                new Response(JSON.stringify({ candidates: [candidate] })),
            dashboardDatabase: {
                query: async () => {
                    throw new Error("dashboard unavailable");
                },
            },
        }
    );

    assert.equal(result.groups.eligible.length, 1);
    assert.equal(result.snapshot.candidates.length, 1);
});
