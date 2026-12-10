export type TimelineMessage = {
    id: string;
    role: string;
    parts: Array<{ type: string; text: string }>;
    createdAt?: string;
};

function messageText(message: TimelineMessage): string {
    return message.parts
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("");
}

function sameRenderedMessage(
    left: TimelineMessage,
    right: TimelineMessage
): boolean {
    return left.role === right.role && messageText(left) === messageText(right);
}

/**
 * Loaded history is authoritative for persisted events. Live messages may
 * repeat a suffix of that history after the session is created or refreshed.
 * Remove only that overlapping sequence, not every equal role/content pair:
 * a user is allowed to intentionally send the same text more than once.
 */
export function mergeChatMessageTimeline<T extends TimelineMessage>(
    loadedMessages: readonly T[],
    liveMessages: readonly T[]
): T[] {
    if (loadedMessages.length === 0) return [...liveMessages];
    if (liveMessages.length === 0) return [...loadedMessages];

    const maximumOverlap = Math.min(
        loadedMessages.length,
        liveMessages.length
    );
    let overlap = 0;

    for (let size = maximumOverlap; size > 0; size -= 1) {
        const loadedStart = loadedMessages.length - size;
        const matches = liveMessages
            .slice(0, size)
            .every((message, index) =>
                sameRenderedMessage(
                    loadedMessages[loadedStart + index],
                    message
                )
            );
        if (matches) {
            overlap = size;
            break;
        }
    }

    return [...loadedMessages, ...liveMessages.slice(overlap)];
}
