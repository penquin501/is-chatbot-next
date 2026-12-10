import assert from "node:assert/strict";
import test from "node:test";

import {
    OwnedSessionNotFoundError,
    requireOwnedSession,
    resolveChatSessionAccess,
} from "./session-access-policy.ts";

test("uses an existing session owned by the authenticated user", async () => {
    const access = await resolveChatSessionAccess(
        {
            requestedSessionId: "session-1",
            authenticatedUserId: "user-1",
            message: "หารรถให้หน่อย",
        },
        {
            findOwnedSession: async (sessionId, userId) => ({
                id: sessionId,
                user_id: userId,
            }),
            createSession: async () => {
                throw new Error("must not create a replacement session");
            },
        }
    );

    assert.deepEqual(access, {
        sessionId: "session-1",
        userId: "user-1",
    });
});

test("creates a new session only for the authenticated user", async () => {
    const createdFor = [];
    const access = await resolveChatSessionAccess(
        {
            requestedSessionId: undefined,
            authenticatedUserId: "verified-user",
            message: "อยากได้รถครอบครัว",
        },
        {
            findOwnedSession: async () => null,
            createSession: async (userId) => {
                createdFor.push(userId);
                return "session-new";
            },
        }
    );

    assert.deepEqual(createdFor, ["verified-user"]);
    assert.deepEqual(access, {
        sessionId: "session-new",
        userId: "verified-user",
    });
});

test("does not silently replace another user's session", async () => {
    let created = false;

    await assert.rejects(
        () =>
            resolveChatSessionAccess(
                {
                    requestedSessionId: "another-session",
                    authenticatedUserId: "user-1",
                    message: "ข้อความ",
                },
                {
                    findOwnedSession: async () => null,
                    createSession: async () => {
                        created = true;
                        return "replacement";
                    },
                }
            ),
        OwnedSessionNotFoundError
    );

    assert.equal(created, false);
});

test("returns the same not-found error for missing and non-owned sessions", async () => {
    const findOwnedSession = async () => null;

    for (const sessionId of ["missing-session", "another-user-session"]) {
        await assert.rejects(
            () =>
                requireOwnedSession({
                    sessionId,
                    authenticatedUserId: "user-1",
                    findOwnedSession,
                }),
            (error) => {
                assert.ok(error instanceof OwnedSessionNotFoundError);
                assert.equal(error.status, 404);
                return true;
            }
        );
    }
});
