import type { Pool, PoolClient } from "pg";

import {
    adaptRecommendationProfile,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";
import { OwnedSessionNotFoundError } from "./session-access-policy.ts";
import {
    RecommendationProfileRepository,
    type SaveRecommendationProfileInput,
    type StoredRecommendationProfile,
} from "./profile-repository.ts";

type TransactionPool = Pick<Pool, "connect">;

function bookingEventKey(event: {
    vehicleId: string;
    searchId: string;
    cycleId: string;
    action: string;
    occurredAt: string;
}): string {
    return [
        event.vehicleId,
        event.searchId,
        event.cycleId,
        event.action,
        event.occurredAt,
    ].join(":");
}

/**
 * Keeps booking evidence written by a newer request when an older chat turn
 * reaches persistence after that request. Other fields remain owned by the
 * caller's latest chat calculation.
 */
export function mergeConcurrentBookingState(
    candidate: RecommendationProfile,
    latest: RecommendationProfile
): RecommendationProfile {
    const candidateProfile = adaptRecommendationProfile(candidate);
    const latestProfile = adaptRecommendationProfile(latest);
    const candidateEvents = new Set(
        candidateProfile.bookingEvents.map(bookingEventKey)
    );
    const latestHasNewBookingEvent = latestProfile.bookingEvents.some(
        (event) => !candidateEvents.has(bookingEventKey(event))
    );

    if (!latestHasNewBookingEvent) return candidateProfile;

    return {
        ...candidateProfile,
        activeCycle: {
            ...candidateProfile.activeCycle,
            status: latestProfile.activeCycle.status,
            updatedAt: latestProfile.activeCycle.updatedAt,
            pendingBookingRequest:
                latestProfile.activeCycle.pendingBookingRequest,
        },
        bookings: latestProfile.bookings,
        bookingEvents: latestProfile.bookingEvents,
    };
}

export async function saveRecommendationProfileWithSessionLock(
    params: SaveRecommendationProfileInput & { pool: TransactionPool }
): Promise<StoredRecommendationProfile> {
    const client = await params.pool.connect();
    try {
        await client.query("BEGIN");
        const owned = await client.query(
            "SELECT 1 FROM chat_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE",
            [params.sessionId, params.userId]
        );
        if (!owned.rows[0]) throw new OwnedSessionNotFoundError();

        const repository = new RecommendationProfileRepository(client);
        const stored = await repository.findBySessionId(params.sessionId);
        const currentProfile = stored
            ? mergeConcurrentBookingState(
                  params.currentProfile,
                  stored.currentProfile
              )
            : params.currentProfile;
        const saved = await repository.save({
            sessionId: params.sessionId,
            userId: params.userId,
            currentProfile,
            lastExtractedProfile: params.lastExtractedProfile,
            isValid: params.isValid,
            errors: params.errors,
        });

        await client.query("COMMIT");
        return saved;
    } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
    } finally {
        (client as PoolClient).release();
    }
}
