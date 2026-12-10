type OwnedSession = {
    id: string;
    user_id: string;
};

type SessionAccessDependencies = {
    findOwnedSession: (
        sessionId: string,
        authenticatedUserId: string
    ) => Promise<OwnedSession | null>;
    createSession: (
        authenticatedUserId: string,
        message: string
    ) => Promise<string>;
};

export class OwnedSessionNotFoundError extends Error {
    readonly status = 404;

    constructor() {
        super("Session not found");
        this.name = "OwnedSessionNotFoundError";
    }
}

export async function requireOwnedSession(params: {
    sessionId: string;
    authenticatedUserId: string;
    findOwnedSession: SessionAccessDependencies["findOwnedSession"];
}): Promise<OwnedSession> {
    const session = await params.findOwnedSession(
        params.sessionId,
        params.authenticatedUserId
    );

    if (!session) {
        throw new OwnedSessionNotFoundError();
    }

    return session;
}

export async function resolveChatSessionAccess(
    params: {
        requestedSessionId: unknown;
        authenticatedUserId: string;
        message: string;
    },
    dependencies: SessionAccessDependencies
): Promise<{ sessionId: string; userId: string }> {
    const requestedSessionId =
        typeof params.requestedSessionId === "string" &&
        params.requestedSessionId.trim() !== ""
            ? params.requestedSessionId
            : null;

    if (!requestedSessionId) {
        const sessionId = await dependencies.createSession(
            params.authenticatedUserId,
            params.message
        );
        return { sessionId, userId: params.authenticatedUserId };
    }

    const session = await requireOwnedSession({
        sessionId: requestedSessionId,
        authenticatedUserId: params.authenticatedUserId,
        findOwnedSession: dependencies.findOwnedSession,
    });

    return {
        sessionId: session.id,
        userId: params.authenticatedUserId,
    };
}
