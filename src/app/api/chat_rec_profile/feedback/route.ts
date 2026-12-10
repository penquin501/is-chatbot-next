import { NextRequest } from "next/server";
import { getDatabase } from "@/lib/database";
import { AuthenticationRequiredError } from "@/lib/supabase/authenticated-user";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import {
    buildSearchFeedbackSnapshot,
    FeedbackSearchNotFoundError,
    saveOwnedRecommendationFeedback,
} from "@/modules/recommendation/owned-feedback";
import { OwnedSessionNotFoundError } from "@/modules/recommendation/session-access-policy";
import { RecommendationProfileRepository } from "@/modules/recommendation/profile-repository";
import {
    setWishlistSelection,
    WishlistVehicleNotPresentedError,
} from "@/modules/recommendation/session-wishlist";
import {
    BookingNotActiveError,
    BookingStatusNotEligibleError,
    BookingVehicleNotPresentedError,
    cancelSessionBooking,
    confirmSessionBooking,
    isBookingStatusEligible,
} from "@/modules/recommendation/session-booking";
import { updateDealerCarStatus } from "@/modules/recommendation/dealer-booking-api";
import { recordBusinessDashboardEvent } from "@/modules/recommendation/business-dashboard-events";

export const dynamic = "force-dynamic";
const pool = getDatabase();

export async function GET(req: NextRequest) {
    try {
        const userId = await getServerAuthenticatedUserId();
        const sessionId = new URL(req.url).searchParams.get("sessionId");
        if (!sessionId) {
            return Response.json({ ok: false, error: "sessionId is required" }, { status: 400 });
        }
        const owned = await pool.query(
            "SELECT 1 FROM chat_sessions WHERE id = $1 AND user_id = $2",
            [sessionId, userId]
        );
        if (!owned.rows[0]) throw new OwnedSessionNotFoundError();
        const stored = await new RecommendationProfileRepository(pool)
            .findBySessionId(sessionId);
        return Response.json({
            ok: true,
            wishlist: stored?.currentProfile.wishlist ?? [],
            bookings: stored?.currentProfile.bookings ?? [],
        });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError)
            return Response.json({ ok: false, error: "authentication required" }, { status: 401 });
        if (error instanceof OwnedSessionNotFoundError)
            return Response.json({ ok: false, error: "session not found" }, { status: 404 });
        return Response.json({ ok: false, error: "failed to load wishlist" }, { status: 500 });
    }
}

// POST: บันทึก feedback ลูกค้า (👍/👎 ต่อ expert/car/search, หรือ "เลือกคันนี้")
// body: { sessionId, targetType: 'expert'|'car'|'search', targetId, vote?: 'up'|'down', selected?: boolean }
// ต้องสร้างตาราง recommendation_feedback ก่อน (ดู src/modules/recommendation/feedback.sql)
export async function POST(req: NextRequest) {
    try {
        const userId = await getServerAuthenticatedUserId();
        const body = await req.json();
        const { sessionId, targetType, targetId } = body ?? {};
        const vote = body?.vote ?? null; // 'up' | 'down' | null
        const selected = typeof body?.selected === "boolean" ? body.selected : null;
        const bookingAction =
            body?.bookingAction === "confirm" ||
            body?.bookingAction === "cancel"
                ? body.bookingAction
                : null;

        if (
            typeof sessionId !== "string" ||
            sessionId.trim() === "" ||
            (targetType !== "expert" &&
                targetType !== "car" &&
                targetType !== "search") ||
            typeof targetId !== "string" ||
            targetId.trim() === ""
        ) {
            return Response.json(
                {
                    ok: false,
                    error: "sessionId, targetType('expert'|'car'|'search'), targetId are required",
                },
                { status: 400 }
            );
        }

        if (vote !== null && vote !== "up" && vote !== "down") {
            return Response.json(
                { ok: false, error: "vote must be 'up' | 'down'" },
                { status: 400 }
            );
        }

        if (targetType === "car" && bookingAction !== null) {
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const owned = await client.query(
                    "SELECT 1 FROM chat_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE",
                    [sessionId, userId]
                );
                if (!owned.rows[0]) throw new OwnedSessionNotFoundError();
                const repository = new RecommendationProfileRepository(client);
                const stored = await repository.findBySessionId(sessionId);
                if (!stored) throw new BookingVehicleNotPresentedError();
                const bookingParams = {
                    profile: stored.currentProfile,
                    vehicleId: targetId,
                    now: new Date().toISOString(),
                };
                const candidate = stored.currentProfile.activeCycle.searchSnapshots
                    .flatMap((snapshot) => snapshot.candidates)
                    .find((item) => item.vehicleId === targetId);
                if (bookingAction === "confirm") {
                    const previous = candidate?.facts.saleStatusId;
                    if (!isBookingStatusEligible(previous)) {
                        throw new BookingStatusNotEligibleError();
                    }
                    await updateDealerCarStatus({
                        carId: targetId,
                        saleStatusId: 4,
                        ...(previous === 1 || previous === 2 || previous === 3
                            ? { previousSaleStatusId: previous }
                            : {}),
                    });
                    await recordBusinessDashboardEvent(client, {
                        eventKey: `${sessionId}:${targetId}:booking-attempted:${bookingParams.now}`,
                        eventType: "booking_attempted",
                        sessionId,
                        cycleId: stored.currentProfile.activeCycle.cycleId,
                        searchId: stored.currentProfile.activeCycle.searchSnapshots
                            .find((snapshot) => snapshot.candidates.some((item) => item.vehicleId === targetId))
                            ?.searchId ?? null,
                        vehicleId: targetId,
                        occurredAt: bookingParams.now,
                        facts: candidate?.facts ?? null,
                        saleStatusId: 4,
                        metadata: { source: "feedback" },
                    });
                } else {
                    const booking = stored.currentProfile.bookings.find(
                        (item) => item.vehicleId === targetId && item.status === "booked"
                    );
                    if (!booking) throw new BookingNotActiveError();
                    const previous = booking?.previousSaleStatusId;
                    await updateDealerCarStatus({
                        carId: targetId,
                        saleStatusId: previous === 1 || previous === 2 || previous === 3 ? previous : 1,
                    });
                }
                const updated =
                    bookingAction === "confirm"
                        ? confirmSessionBooking(bookingParams)
                        : cancelSessionBooking(bookingParams);
                await repository.save({
                    sessionId,
                    userId,
                    currentProfile: updated,
                    lastExtractedProfile: stored.lastExtractedProfile,
                    isValid: true,
                    errors: [],
                });
                const bookingEvent = updated.bookingEvents.at(-1);
                if (bookingEvent) {
                    const booking = updated.bookings.find(
                        (item) => item.vehicleId === targetId,
                    );
                    await recordBusinessDashboardEvent(client, {
                        eventKey: `${sessionId}:${targetId}:${bookingEvent.action}:${bookingEvent.occurredAt}`,
                        eventType:
                            bookingEvent.action === "booked"
                                ? "booking_confirmed"
                                : "booking_cancelled",
                        sessionId,
                        cycleId: bookingEvent.cycleId,
                        searchId: bookingEvent.searchId,
                        vehicleId: targetId,
                        occurredAt: bookingEvent.occurredAt,
                        facts: booking?.facts ?? candidate?.facts ?? null,
                        saleStatusId:
                            bookingEvent.action === "booked"
                                ? 4
                                : booking?.previousSaleStatusId ?? 1,
                    });
                }
                await client.query("COMMIT");
                return Response.json({
                    ok: true,
                    wishlist: updated.wishlist,
                    bookings: updated.bookings,
                    cycleStatus: updated.activeCycle.status,
                });
            } catch (error) {
                await client.query("ROLLBACK");
                throw error;
            } finally {
                client.release();
            }
        }

        if (targetType === "car" && typeof selected === "boolean") {
            const client = await pool.connect();
            try {
                await client.query("BEGIN");
                const owned = await client.query(
                    "SELECT 1 FROM chat_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE",
                    [sessionId, userId]
                );
                if (!owned.rows[0]) throw new OwnedSessionNotFoundError();
                const repository = new RecommendationProfileRepository(client);
                const stored = await repository.findBySessionId(sessionId);
                if (!stored) throw new WishlistVehicleNotPresentedError();
                const updated = setWishlistSelection({
                    profile: stored.currentProfile,
                    vehicleId: targetId,
                    selected,
                    now: new Date().toISOString(),
                });
                await repository.save({
                    sessionId,
                    userId,
                    currentProfile: updated,
                    lastExtractedProfile: stored.lastExtractedProfile,
                    isValid: true,
                    errors: [],
                });
                const interestEvent = updated.interestEvents.at(-1);
                if (interestEvent) {
                    const wishlistItem = updated.wishlist.find(
                        (item) => item.vehicleId === targetId,
                    );
                    const candidate = stored.currentProfile.activeCycle.searchSnapshots
                        .flatMap((snapshot) => snapshot.candidates)
                        .find((item) => item.vehicleId === targetId);
                    await recordBusinessDashboardEvent(client, {
                        eventKey: `${sessionId}:${targetId}:interest:${interestEvent.action}:${interestEvent.occurredAt}`,
                        eventType:
                            interestEvent.action === "selected"
                                ? "vehicle_interested"
                                : "vehicle_uninterested",
                        sessionId,
                        cycleId: stored.currentProfile.activeCycle.cycleId,
                        searchId: interestEvent.searchId,
                        vehicleId: targetId,
                        occurredAt: interestEvent.occurredAt,
                        facts: wishlistItem?.facts ?? candidate?.facts ?? null,
                    });
                    const interestFacts = wishlistItem?.facts ?? candidate?.facts ?? null;
                    if (interestFacts?.saleStatusId !== null &&
                        interestFacts?.saleStatusId !== undefined &&
                        interestFacts.saleStatusId >= 4) {
                        await recordBusinessDashboardEvent(client, {
                            eventKey: `${sessionId}:${targetId}:booking-unavailable:${interestEvent.occurredAt}`,
                            eventType: "booking_unavailable",
                            sessionId,
                            cycleId: stored.currentProfile.activeCycle.cycleId,
                            searchId: interestEvent.searchId,
                            vehicleId: targetId,
                            occurredAt: interestEvent.occurredAt,
                            facts: interestFacts,
                            saleStatusId: interestFacts.saleStatusId,
                        });
                    }
                }
                await client.query("COMMIT");
                return Response.json({
                    ok: true,
                    wishlist: updated.wishlist,
                    bookings: updated.bookings,
                });
            } catch (error) {
                await client.query("ROLLBACK");
                throw error;
            } finally {
                client.release();
            }
        }

        let criteriaSnapshot = null;
        if (targetType === "search") {
            const owned = await pool.query(
                "SELECT 1 FROM chat_sessions WHERE id = $1 AND user_id = $2",
                [sessionId, userId]
            );
            if (!owned.rows[0]) throw new OwnedSessionNotFoundError();
            const stored = await new RecommendationProfileRepository(pool)
                .findBySessionId(sessionId);
            if (!stored) throw new FeedbackSearchNotFoundError();
            criteriaSnapshot = buildSearchFeedbackSnapshot(
                stored.currentProfile,
                targetId
            );
        }

        await saveOwnedRecommendationFeedback(pool, {
            sessionId,
            userId,
            targetType,
            targetId,
            vote,
            selected,
            criteriaSnapshot,
        });
        return Response.json({ ok: true });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) {
            return Response.json(
                { ok: false, error: "authentication required" },
                { status: 401 }
            );
        }
        if (error instanceof OwnedSessionNotFoundError) {
            return Response.json(
                { ok: false, error: "session not found" },
                { status: 404 }
            );
        }
        if (error instanceof WishlistVehicleNotPresentedError) {
            return Response.json(
                { ok: false, error: error.message },
                { status: 400 }
            );
        }
        if (error instanceof BookingVehicleNotPresentedError) {
            return Response.json(
                { ok: false, error: error.message },
                { status: 400 }
            );
        }
        if (error instanceof BookingNotActiveError) {
            return Response.json(
                { ok: false, error: error.message },
                { status: 400 }
            );
        }
        if (error instanceof BookingStatusNotEligibleError) {
            return Response.json(
                { ok: false, error: error.message },
                { status: 400 }
            );
        }
        if (error instanceof FeedbackSearchNotFoundError) {
            return Response.json(
                { ok: false, error: error.message },
                { status: 400 }
            );
        }
        console.error("feedback POST error:", error);
        return Response.json(
            {
                ok: false,
                error: "failed to save feedback",
                detail: error instanceof Error ? error.message : "unknown error",
            },
            { status: 500 }
        );
    }
}
