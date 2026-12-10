import {
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";

export class BookingVehicleNotPresentedError extends Error {
    constructor() {
        super("vehicle was not presented in this session");
        this.name = "BookingVehicleNotPresentedError";
    }
}

export class BookingNotActiveError extends Error {
    constructor() {
        super("vehicle does not have an active booking");
        this.name = "BookingNotActiveError";
    }
}

export class BookingStatusNotEligibleError extends Error {
    constructor() {
        super("vehicle sale status is not eligible for booking");
        this.name = "BookingStatusNotEligibleError";
    }
}

export function bookingPreviousStatus(
    saleStatusId: number | null | undefined
): 1 | 2 | 3 | null {
    return saleStatusId === 1 || saleStatusId === 2 || saleStatusId === 3
        ? saleStatusId
        : null;
}

export function isBookingStatusEligible(
    saleStatusId: number | null | undefined
): boolean {
    return saleStatusId === null ||
        saleStatusId === undefined ||
        saleStatusId === 1 ||
        saleStatusId === 2 ||
        saleStatusId === 3;
}

export function confirmSessionBooking(params: {
    profile: RecommendationProfile;
    vehicleId: string;
    now: string;
}): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(params.profile);
    const existing = profile.bookings.find(
        (item) => item.vehicleId === params.vehicleId
    );
    if (existing?.status === "booked") return profile;

    const previousSaleStatusId = bookingPreviousStatus(
        existing?.facts.saleStatusId ??
            profile.activeCycle.searchSnapshots
                .flatMap((snapshot) => snapshot.candidates)
                .find((candidate) => candidate.vehicleId === params.vehicleId)
                ?.facts.saleStatusId
    );
    const currentSaleStatusId =
        existing?.facts.saleStatusId ??
        profile.activeCycle.searchSnapshots
            .flatMap((snapshot) => snapshot.candidates)
            .find((candidate) => candidate.vehicleId === params.vehicleId)
            ?.facts.saleStatusId ??
        null;
    if (!isBookingStatusEligible(currentSaleStatusId)) {
        throw new BookingStatusNotEligibleError();
    }

    if (existing?.status === "cancelled") {
        return {
            ...profile,
            activeCycle: {
                ...profile.activeCycle,
                status: "completed",
                updatedAt: params.now,
            },
            bookings: profile.bookings.map((item) =>
                item.vehicleId === params.vehicleId
                    ? {
                          ...item,
                          status: "booked",
                          previousSaleStatusId,
                          bookedAt: params.now,
                          cancelledAt: null,
                      }
                    : item
            ),
            bookingEvents: [
                ...profile.bookingEvents,
                {
                    vehicleId: existing.vehicleId,
                    searchId: existing.searchId,
                    cycleId: existing.cycleId,
                    action: "booked",
                    occurredAt: params.now,
                },
            ],
        };
    }

    let presented:
        | {
              searchId: string;
              cycleId: string;
              facts: CompleteRecommendationProfile["wishlist"][number]["facts"];
          }
        | undefined;

    for (const snapshot of [
        ...profile.cycleHistory.flatMap(
            (archive) => archive.cycle.searchSnapshots
        ),
        ...profile.activeCycle.searchSnapshots,
    ]) {
        const candidate = snapshot.candidates.find(
            (item) => item.vehicleId === params.vehicleId
        );
        if (candidate) {
            presented = {
                searchId: snapshot.searchId,
                cycleId: snapshot.cycleId,
                facts: candidate.facts,
            };
        }
    }

    if (!presented) throw new BookingVehicleNotPresentedError();

    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            status: "completed",
            updatedAt: params.now,
        },
        bookings: [
            ...profile.bookings,
            {
                vehicleId: params.vehicleId,
                searchId: presented.searchId,
                cycleId: presented.cycleId,
                facts: presented.facts,
                status: "booked",
                previousSaleStatusId,
                bookedAt: params.now,
                cancelledAt: null,
            },
        ],
        bookingEvents: [
            ...profile.bookingEvents,
            {
                vehicleId: params.vehicleId,
                searchId: presented.searchId,
                cycleId: presented.cycleId,
                action: "booked",
                occurredAt: params.now,
            },
        ],
    };
}

export function cancelSessionBooking(params: {
    profile: RecommendationProfile;
    vehicleId: string;
    now: string;
}): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(params.profile);
    const existing = profile.bookings.find(
        (item) =>
            item.vehicleId === params.vehicleId && item.status === "booked"
    );
    if (!existing) throw new BookingNotActiveError();

    return {
        ...profile,
        bookings: profile.bookings.map((item) =>
            item.vehicleId === params.vehicleId
                ? {
                      ...item,
                      status: "cancelled",
                      cancelledAt: params.now,
                  }
                : item
        ),
        bookingEvents: [
            ...profile.bookingEvents,
            {
                vehicleId: existing.vehicleId,
                searchId: existing.searchId,
                cycleId: existing.cycleId,
                action: "cancelled",
                occurredAt: params.now,
            },
        ],
    };
}
