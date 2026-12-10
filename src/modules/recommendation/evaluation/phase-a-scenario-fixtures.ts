import {
    createDefaultRecommendationProfile,
    type CompleteRecommendationProfile,
} from "../profile-types.ts";

export const PHASE_A_SCENARIO_FIXTURE_VERSION =
    "wp5-phase-a-scenario-fixtures-v1";

const FIXTURE_TIME = "2026-07-29T00:00:00.000Z";

function vehicleFacts(
    carId: string,
    title: string,
    price: number,
    year: number,
    mileageKm: number
) {
    return {
        carId,
        title,
        price,
        year,
        mileageKm,
        bodyType: "SUV/MPV",
        brand: "Toyota",
        model: title.replace(/^Toyota /, ""),
        fuel: null,
        transmission: "auto",
        features: [],
        highlights: [],
    };
}

function confirmedBase(): CompleteRecommendationProfile {
    const profile = createDefaultRecommendationProfile();
    return {
        ...profile,
        budgetMax: 600_000,
        preferredBrands: ["toyota"],
        preferredBodyTypes: ["sedan"],
        transmission: "auto",
        maxMileage: 40_000,
        activeCycle: {
            ...profile.activeCycle,
            cycleId: "fixture-cycle-base",
            status: "recommended",
            startedAt: FIXTURE_TIME,
            updatedAt: FIXTURE_TIME,
            informationStatus: "sufficient",
        },
    };
}

export function phaseAScenarioFixture(
    profileId: string
): CompleteRecommendationProfile | undefined {
    if (profileId === "SP-R-01" || profileId === "SP-H-01") {
        return confirmedBase();
    }
    if (profileId === "SP-R-04") {
        const profile = confirmedBase();
        return {
            ...profile,
            cycleHistory: [
                {
                    cycle: profile.activeCycle,
                    requirementSnapshot: {
                        budgetMin: profile.budgetMin,
                        budgetMax: profile.budgetMax,
                        preferredBrands: [...profile.preferredBrands],
                        avoidBrands: [...profile.avoidBrands],
                        preferredBodyTypes: [...profile.preferredBodyTypes],
                        yearMin: profile.yearMin,
                        yearMax: profile.yearMax,
                        transmission: profile.transmission,
                        maxMileage: profile.maxMileage,
                    },
                    closedAt: FIXTURE_TIME,
                    closeReason: "user_reset",
                },
            ],
        };
    }
    if (profileId === "SP-R-02") {
        const profile = confirmedBase();
        const facts = [
            vehicleFacts("fixture-veloz", "Toyota Veloz", 619_000, 2022, 37_000),
            vehicleFacts("fixture-sienta", "Toyota Sienta", 498_000, 2018, 55_000),
            vehicleFacts("fixture-innova", "Toyota Innova", 579_000, 2020, 62_000),
        ];
        return {
            ...profile,
            wishlist: facts.map((item, index) => ({
                vehicleId: item.carId,
                searchId: "fixture-search-wishlist",
                facts: item,
                selectedAt: new Date(
                    Date.parse(FIXTURE_TIME) + index * 1_000
                ).toISOString(),
            })),
            interestEvents: facts.map((item, index) => ({
                vehicleId: item.carId,
                searchId: "fixture-search-wishlist",
                action: "selected" as const,
                occurredAt: new Date(
                    Date.parse(FIXTURE_TIME) + index * 1_000
                ).toISOString(),
            })),
        };
    }
    if (profileId === "SP-R-03") {
        const profile = confirmedBase();
        const facts = vehicleFacts(
            "fixture-veloz",
            "Toyota Veloz",
            619_000,
            2022,
            37_000
        );
        return {
            ...profile,
            activeCycle: {
                ...profile.activeCycle,
                status: "completed",
            },
            bookings: [
                {
                    vehicleId: facts.carId,
                    searchId: "fixture-search-booking",
                    cycleId: "fixture-cycle-booking",
                    facts,
                    status: "booked",
                    bookedAt: FIXTURE_TIME,
                    cancelledAt: null,
                },
            ],
            bookingEvents: [
                {
                    vehicleId: facts.carId,
                    searchId: "fixture-search-booking",
                    cycleId: "fixture-cycle-booking",
                    action: "booked",
                    occurredAt: FIXTURE_TIME,
                },
            ],
        };
    }
    return undefined;
}
