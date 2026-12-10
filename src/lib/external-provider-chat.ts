export type ExternalChatMessage = {
    role: "system" | "user" | "assistant";
    content: string;
};

export type ExternalChatResult = {
    content: string;
    inputTokens: number | null;
    outputTokens: number | null;
};

type ExternalChatOptions = {
    model: string;
    messages: ExternalChatMessage[];
    apiKey: string;
    baseUrl: string;
    maxTokens?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
};

function requireText(value: unknown, label: string): string {
    if (typeof value !== "string" || !value.trim()) {
        throw new Error(`${label} returned no text content`);
    }
    return value;
}

function tokenCount(value: unknown): number | null {
    return typeof value === "number" && value >= 0 ? value : null;
}

async function providerRequestError(
    response: Response,
    provider: string
): Promise<Error> {
    let detail = "";
    try {
        const data = (await response.json()) as {
            error?: { message?: unknown };
            message?: unknown;
        };
        const message = data.error?.message ?? data.message;
        if (typeof message === "string" && message.trim()) {
            detail = `: ${message.trim()}`;
        }
    } catch {
        // Preserve the status-only error when a provider does not return JSON.
    }
    return new Error(`${provider} chat request failed: ${response.status}${detail}`);
}

export async function chatAnthropicWithMetadata(
    options: ExternalChatOptions
): Promise<ExternalChatResult> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const system = options.messages
        .filter((message) => message.role === "system")
        .map((message) => message.content)
        .join("\n\n");
    const messages = options.messages
        .filter((message) => message.role !== "system")
        .map((message) => ({
            role: message.role,
            content: message.content,
        }));
    const response = await fetchImpl(`${options.baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-api-key": options.apiKey,
            "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
            model: options.model,
            max_tokens: options.maxTokens ?? 1024,
            ...(system ? { system } : {}),
            messages,
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
    });
    if (!response.ok) {
        throw await providerRequestError(response, "Anthropic");
    }
    const data = (await response.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
    };
    const content = requireText(
        data.content
            ?.filter((block) => block.type === "text")
            .map((block) => block.text ?? "")
            .join(""),
        "Anthropic"
    );
    return {
        content,
        inputTokens: tokenCount(data.usage?.input_tokens),
        outputTokens: tokenCount(data.usage?.output_tokens),
    };
}

export async function chatOpenRouterWithMetadata(
    options: ExternalChatOptions
): Promise<ExternalChatResult> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(
        `${options.baseUrl}/chat/completions`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${options.apiKey}`,
            },
            body: JSON.stringify({
                model: options.model,
                messages: options.messages,
                ...(options.maxTokens !== undefined
                    ? { max_tokens: options.maxTokens }
                    : {}),
            }),
            signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
        }
    );
    if (!response.ok) {
        throw await providerRequestError(response, "OpenRouter");
    }
    const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
        };
    };
    return {
        content: requireText(
            data.choices?.[0]?.message?.content,
            "OpenRouter"
        ),
        inputTokens: tokenCount(data.usage?.prompt_tokens),
        outputTokens: tokenCount(data.usage?.completion_tokens),
    };
}

export async function chatGoogleWithMetadata(
    options: ExternalChatOptions
): Promise<ExternalChatResult> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const systemInstruction = options.messages
        .filter((message) => message.role === "system")
        .map((message) => message.content)
        .join("\n\n");
    const contents = options.messages
        .filter((message) => message.role !== "system")
        .map((message) => ({
            role: message.role === "assistant" ? "model" : "user",
            parts: [{ text: message.content }],
        }));
    const response = await fetchImpl(
        `${options.baseUrl}/models/${encodeURIComponent(options.model)}:generateContent`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": options.apiKey,
            },
            body: JSON.stringify({
                ...(systemInstruction
                    ? { systemInstruction: { parts: [{ text: systemInstruction }] } }
                    : {}),
                contents,
                ...(options.maxTokens !== undefined
                    ? { generationConfig: { maxOutputTokens: options.maxTokens } }
                    : {}),
            }),
            signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
        }
    );
    if (!response.ok) {
        throw await providerRequestError(response, "Google");
    }
    const data = (await response.json()) as {
        candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
        }>;
        usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
        };
    };
    return {
        content: requireText(
            data.candidates?.[0]?.content?.parts
                ?.map((part) => part.text ?? "")
                .join(""),
            "Google"
        ),
        inputTokens: tokenCount(data.usageMetadata?.promptTokenCount),
        outputTokens: tokenCount(data.usageMetadata?.candidatesTokenCount),
    };
}
