import assert from "node:assert/strict";
import test from "node:test";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import {
    BookingNotActiveError,
    BookingVehicleNotPresentedError,
    cancelSessionBooking,
    confirmSessionBooking,
    isBookingStatusEligible,
} from "./session-booking.ts";

function profile() {
    const value = createDefaultRecommendationProfile();
    value.activeCycle.cycleId = "cycle-1";
    value.activeCycle.status = "recommended";
    value.activeCycle.searchSnapshots = [{
        searchId: "search-1",
        cycleId: "cycle-1",
        searchedAt: "2026-07-28T00:00:00.000Z",
        filteringRuleVersion: "test",
        requestBody: {},
        rawCandidateCount: 2,
        candidates: ["car-1", "car-2"].map((vehicleId) => ({
            vehicleId,
            status: "eligible",
            facts: {
                carId: vehicleId,
                title: vehicleId === "car-1" ? "TOYOTA VELOZ" : "TOYOTA YARIS",
                price: vehicleId === "car-1" ? 619000 : 399000,
                year: 2022,
                mileageKm: 37000,
                bodyType: "mpv-suv",
                brand: "TOYOTA",
                model: null,
                fuel: null,
                transmission: "auto",
                features: [],
                highlights: [],
            },
            decisions: [],
        })),
        rankings: [],
    }];
    return value;
}

test("booking availability matches the dealer sale status contract", () => {
    assert.equal(isBookingStatusEligible(null), true);
    assert.equal(isBookingStatusEligible(1), true);
    assert.equal(isBookingStatusEligible(2), true);
    assert.equal(isBookingStatusEligible(3), true);
    assert.equal(isBookingStatusEligible(4), false);
    assert.equal(isBookingStatusEligible(7), false);
});

test("first confirmed booking completes the cycle and keeps evidence", () => {
    const booked = confirmSessionBooking({
        profile: profile(),
        vehicleId: "car-1",
        now: "2026-07-28T01:00:00.000Z",
    });

    assert.equal(booked.activeCycle.status, "completed");
    assert.equal(booked.bookings.length, 1);
    assert.equal(booked.bookingEvents.length, 1);
    assert.equal(booked.bookings[0].facts.title, "TOYOTA VELOZ");
});

test("same vehicle cannot be booked twice while different vehicles can", () => {
    const first = confirmSessionBooking({
        profile: profile(),
        vehicleId: "car-1",
        now: "2026-07-28T01:00:00.000Z",
    });
    const repeated = confirmSessionBooking({
        profile: first,
        vehicleId: "car-1",
        now: "2026-07-28T01:01:00.000Z",
    });
    const second = confirmSessionBooking({
        profile: repeated,
        vehicleId: "car-2",
        now: "2026-07-28T01:02:00.000Z",
    });

    assert.equal(repeated.bookings.length, 1);
    assert.equal(repeated.bookingEvents.length, 1);
    assert.equal(second.bookings.length, 2);
    assert.equal(second.bookingEvents.length, 2);
});

test("rejects a vehicle that was not presented in the session", () => {
    assert.throws(
        () => confirmSessionBooking({
            profile: profile(),
            vehicleId: "other-car",
            now: "2026-07-28T01:00:00.000Z",
        }),
        BookingVehicleNotPresentedError
    );
});

test("cancels an active booking without reopening the completed cycle", () => {
    const booked = confirmSessionBooking({
        profile: profile(),
        vehicleId: "car-1",
        now: "2026-07-28T01:00:00.000Z",
    });
    const cancelled = cancelSessionBooking({
        profile: booked,
        vehicleId: "car-1",
        now: "2026-07-28T01:05:00.000Z",
    });

    assert.equal(cancelled.activeCycle.status, "completed");
    assert.equal(cancelled.bookings[0].status, "cancelled");
    assert.equal(
        cancelled.bookings[0].cancelledAt,
        "2026-07-28T01:05:00.000Z"
    );
    assert.deepEqual(
        cancelled.bookingEvents.map((event) => event.action),
        ["booked", "cancelled"]
    );
});

test("rebooks the same vehicle while preserving its event history", () => {
    const booked = confirmSessionBooking({
        profile: profile(),
        vehicleId: "car-1",
        now: "2026-07-28T01:00:00.000Z",
    });
    const cancelled = cancelSessionBooking({
        profile: booked,
        vehicleId: "car-1",
        now: "2026-07-28T01:05:00.000Z",
    });
    const rebooked = confirmSessionBooking({
        profile: cancelled,
        vehicleId: "car-1",
        now: "2026-07-28T01:10:00.000Z",
    });

    assert.equal(rebooked.bookings.length, 1);
    assert.equal(rebooked.bookings[0].status, "booked");
    assert.equal(rebooked.bookings[0].cancelledAt, null);
    assert.equal(rebooked.bookings[0].bookedAt, "2026-07-28T01:10:00.000Z");
    assert.deepEqual(
        rebooked.bookingEvents.map((event) => event.action),
        ["booked", "cancelled", "booked"]
    );
});

test("rejects cancellation when the vehicle has no active booking", () => {
    assert.throws(
        () =>
            cancelSessionBooking({
                profile: profile(),
                vehicleId: "car-1",
                now: "2026-07-28T01:00:00.000Z",
            }),
        BookingNotActiveError
    );
});

test("cancelling one of several bookings leaves the other booking active", () => {
    const first = confirmSessionBooking({
        profile: profile(),
        vehicleId: "car-1",
        now: "2026-07-28T01:00:00.000Z",
    });
    const second = confirmSessionBooking({
        profile: first,
        vehicleId: "car-2",
        now: "2026-07-28T01:01:00.000Z",
    });
    const cancelled = cancelSessionBooking({
        profile: second,
        vehicleId: "car-1",
        now: "2026-07-28T01:05:00.000Z",
    });

    assert.equal(
        cancelled.bookings.find((item) => item.vehicleId === "car-1")?.status,
        "cancelled"
    );
    assert.equal(
        cancelled.bookings.find((item) => item.vehicleId === "car-2")?.status,
        "booked"
    );
});
