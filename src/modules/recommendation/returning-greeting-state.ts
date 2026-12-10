export const FRESH_CHAT_SESSION_KEY = "freshChatSessionId";

type SessionStorageReader = Pick<Storage, "getItem" | "removeItem">;

export function consumeFreshChatSession(
    storage: SessionStorageReader,
    sessionId: string
): boolean {
    if (storage.getItem(FRESH_CHAT_SESSION_KEY) !== sessionId) {
        return false;
    }

    storage.removeItem(FRESH_CHAT_SESSION_KEY);
    return true;
}
