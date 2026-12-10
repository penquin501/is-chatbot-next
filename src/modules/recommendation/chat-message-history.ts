type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function firstString(
    record: JsonRecord,
    keys: readonly string[]
): string | null {
    for (const key of keys) {
        const value = record[key];
        if (typeof value === "string") {
            return value;
        }
    }

    return null;
}

/**
 * LangChain stores messages as { type, data: { content } }. Older project
 * records used top-level content/text, so keep both formats readable.
 */
export function readStoredMessageContent(message: unknown): string {
    if (!isRecord(message)) {
        return "";
    }

    if (isRecord(message.data)) {
        const nestedContent = firstString(message.data, [
            "content",
            "text",
            "message",
        ]);
        if (nestedContent !== null) {
            return nestedContent;
        }
    }

    return (
        firstString(message, ["content", "text", "message"]) ??
        ""
    );
}

export function readStoredMessageRole(
    messageType: unknown
): "user" | "assistant" {
    return messageType === "ai" || messageType === "assistant"
        ? "assistant"
        : "user";
}
