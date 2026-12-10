import assert from "node:assert/strict";
import test from "node:test";
import { Pool } from "pg";

import { createDefaultRecommendationProfile } from "../../schema/recommendation-profile.schema.ts";
import { RecommendationProfileRepository } from "./profile-repository.ts";
import { saveRecommendationProfileWithSessionLock } from "./profile-concurrency.ts";

const requiredEnvironment = [
    "PG_HOST",
    "PG_PORT",
    "PG_USER",
    "PG_PASSWORD",
    "PG_DATABASE",
];
const missingEnvironment = requiredEnvironment.filter(
    (name) => !process.env[name]
);

test(
    "a stale chat save waits for booking and preserves the committed booking",
    { skip: missingEnvironment.length > 0 ? `missing ${missingEnvironment.join(", ")}` : false },
    async () => {
        const pool = new Pool({
            host: process.env.PG_HOST,
            port: Number(process.env.PG_PORT),
            user: process.env.PG_USER,
            password: process.env.PG_PASSWORD,
            database: process.env.PG_DATABASE,
            ssl:
                process.env.PG_SSL === "false"
                    ? false
                    : { rejectUnauthorized: false },
            max: 4,
            connectionTimeoutMillis: 5000,
        });

        const seed = await pool.connect();
        let sessionId;
        let userId;
        try {
            const user = await seed.query("SELECT id FROM auth.users LIMIT 1");
            assert.ok(user.rows[0]?.id, "local auth user is required");
            userId = user.rows[0].id;
            const session = await seed.query(
                `INSERT INTO chat_sessions (title, user_id)
                 VALUES ($1, $2)
                 RETURNING id`,
                ["profile concurrency regression", userId]
            );
            sessionId = session.rows[0].id;
        } finally {
            seed.release();
        }

        const base = createDefaultRecommendationProfile();
        base.activeCycle.cycleId = "cycle-concurrency";
        base.activeCycle.status = "ready";
        const repository = new RecommendationProfileRepository(pool);
        await repository.save({
            sessionId,
            userId,
            currentProfile: base,
            lastExtractedProfile: base,
            isValid: true,
            errors: [],
        });

        const bookingProfile = createDefaultRecommendationProfile();
        bookingProfile.activeCycle.cycleId = "cycle-concurrency";
        bookingProfile.activeCycle.status = "completed";
        bookingProfile.activeCycle.updatedAt = "2026-12-07T00:00:02.000Z";
        bookingProfile.bookings.push({
            vehicleId: "car-concurrency",
            searchId: "search-concurrency",
            cycleId: "cycle-concurrency",
            facts: {
                carId: "car-concurrency",
                saleStatusId: 4,
                saleStatusName: "booked",
                title: "Toyota Yaris",
                price: 399000,
                year: 2022,
                mileageKm: 18000,
                bodyType: "sedan",
                brand: "TOYOTA",
                model: "YARIS",
                fuel: "เบนซิน",
                transmission: "auto",
                features: [],
                highlights: [],
            },
            previousSaleStatusId: 1,
            status: "booked",
            bookedAt: "2026-12-07T00:00:02.000Z",
            cancelledAt: null,
        });
        bookingProfile.bookingEvents.push({
            vehicleId: "car-concurrency",
            searchId: "search-concurrency",
            cycleId: "cycle-concurrency",
            action: "booked",
            occurredAt: "2026-12-07T00:00:02.000Z",
        });

        const bookingClient = await pool.connect();
        let releaseBooking;
        const bookingLockHeld = new Promise((resolve) => {
            releaseBooking = resolve;
        });
        const bookingWrite = (async () => {
            await bookingClient.query("BEGIN");
            await bookingClient.query(
                "SELECT 1 FROM chat_sessions WHERE id = $1 AND user_id = $2 FOR UPDATE",
                [sessionId, userId]
            );
            await new RecommendationProfileRepository(bookingClient).save({
                sessionId,
                userId,
                currentProfile: bookingProfile,
                lastExtractedProfile: bookingProfile,
                isValid: true,
                errors: [],
            });
            await bookingLockHeld;
            await bookingClient.query("COMMIT");
            bookingClient.release();
        })();

        await new Promise((resolve) => setTimeout(resolve, 50));
        const stale = createDefaultRecommendationProfile();
        stale.activeCycle.cycleId = "cycle-concurrency";
        stale.activeCycle.status = "ready";
        stale.budgetMax = 500000;
        const staleWrite = saveRecommendationProfileWithSessionLock({
            pool,
            sessionId,
            userId,
            currentProfile: stale,
            lastExtractedProfile: stale,
            isValid: true,
            errors: [],
        });

        await new Promise((resolve) => setTimeout(resolve, 50));
        releaseBooking();
        await Promise.all([bookingWrite, staleWrite]);

        const final = await repository.findBySessionId(sessionId);
        assert.equal(final.currentProfile.budgetMax, 500000);
        assert.equal(final.currentProfile.bookings[0].vehicleId, "car-concurrency");
        assert.equal(final.currentProfile.bookingEvents[0].action, "booked");
        assert.equal(final.currentProfile.activeCycle.status, "completed");

        await pool.query("DELETE FROM chat_sessions WHERE id = $1", [sessionId]);
        await pool.end();
    }
);
