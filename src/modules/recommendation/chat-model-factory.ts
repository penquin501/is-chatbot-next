import type { BaseMessage } from "@langchain/core/messages";
import { ChatOpenAI } from "@langchain/openai";

import {
    chatAnthropicWithMetadata,
    chatGoogleWithMetadata,
    chatOpenRouterWithMetadata,
    type ExternalChatMessage,
} from "../../lib/external-provider-chat.ts";
import { chatOllamaWithMetadata, streamOllamaChat } from "../../lib/ollama-chat.ts";
import { instrumentRecommendationChatModel } from "./model-run-metrics.ts";

export type RecommendationModelRole =
    | "intent"
    | "profile"
    | "sales"
    | "advisor";

export type RecommendationModelProvider =
    | "openai"
    | "ollama"
    | "anthropic"
    | "openrouter"
    | "google";

export type RecommendationChatModel = {
    invoke(messages: BaseMessage[]): Promise<{ content: unknown }>;
    stream(messages: BaseMessage[]): Promise<
        AsyncIterable<{ content: unknown }>
    >;
};

export type RecommendationModelConfig = {
    role: RecommendationModelRole;
    provider: RecommendationModelProvider;
    model: string;
    baseUrl?: string;
};

type ModelOptions = {
    temperature?: number;
    maxTokens?: number;
    modelKwargs?: Record<string, unknown>;
    streaming?: boolean;
    timeoutMs?: number;
};

type FactoryDependencies = {
    env?: NodeJS.ProcessEnv;
    createOpenAI?: (
        config: RecommendationModelConfig,
        options: ModelOptions
    ) => RecommendationChatModel;
    createOllama?: (
        config: RecommendationModelConfig,
        options: ModelOptions
    ) => RecommendationChatModel;
    createAnthropic?: (
        config: RecommendationModelConfig,
        options: ModelOptions
    ) => RecommendationChatModel;
    createGoogle?: (
        config: RecommendationModelConfig,
        options: ModelOptions
    ) => RecommendationChatModel;
    createOpenRouter?: (
        config: RecommendationModelConfig,
        options: ModelOptions
    ) => RecommendationChatModel;
};

function openAICompatibleOptions(
    config: RecommendationModelConfig,
    options: ModelOptions
): ModelOptions {
    if (!/^gpt-(?:5\.6(?:-|$)|6(?:\.|-|$))/i.test(config.model)) {
        return options;
    }

    const compatibleOptions = { ...options };
    if (/^gpt-6(?:\.|-|$)/i.test(config.model)) {
        compatibleOptions.modelKwargs = {
            ...options.modelKwargs,
            max_completion_tokens: options.maxTokens,
        };
        delete compatibleOptions.maxTokens;
        delete compatibleOptions.temperature;
    } else {
        delete compatibleOptions.temperature;
    }
    return compatibleOptions;
}

const DEFAULT_PROVIDER: RecommendationModelProvider = "openai";
const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
const DEFAULT_ANTHROPIC_BASE_URL = "https://api.anthropic.com";
const DEFAULT_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

const ROLE_ENV_PREFIX: Record<RecommendationModelRole, string> = {
    intent: "RECOMMENDATION_INTENT",
    profile: "RECOMMENDATION_PROFILE",
    sales: "RECOMMENDATION_SALES",
    advisor: "RECOMMENDATION_ADVISOR",
};

function readNonEmpty(value: string | undefined): string | undefined {
    const normalized = value?.trim();
    return normalized ? normalized : undefined;
}

export function resolveRecommendationModelConfig(
    role: RecommendationModelRole,
    env: NodeJS.ProcessEnv = process.env
): RecommendationModelConfig {
    const prefix = ROLE_ENV_PREFIX[role];
    const providerValue =
        readNonEmpty(env[`${prefix}_PROVIDER`]) ?? DEFAULT_PROVIDER;

    if (
        providerValue !== "openai" &&
        providerValue !== "ollama" &&
        providerValue !== "anthropic" &&
        providerValue !== "openrouter" &&
        providerValue !== "google"
    ) {
        throw new Error(
            `Unsupported ${prefix}_PROVIDER: ${providerValue}`
        );
    }

    const model =
        readNonEmpty(env[`${prefix}_MODEL`]) ??
        (providerValue === "openai" ? DEFAULT_OPENAI_MODEL : undefined);
    if (!model) {
        throw new Error(`${prefix}_MODEL is required for ${providerValue}`);
    }

    return {
        role,
        provider: providerValue,
        model,
        ...(providerValue !== "openai"
            ? {
                  baseUrl: (
                      readNonEmpty(
                          providerValue === "ollama"
                              ? env.OLLAMA_BASE_URL
                              : providerValue === "anthropic"
                                ? env.ANTHROPIC_BASE_URL
                                : env.OPENROUTER_BASE_URL
                      ) ??
                      (providerValue === "ollama"
                          ? "http://127.0.0.1:11434"
                          : providerValue === "anthropic"
                            ? DEFAULT_ANTHROPIC_BASE_URL
                              : providerValue === "google"
                                ? DEFAULT_GOOGLE_BASE_URL
                                : DEFAULT_OPENROUTER_BASE_URL)
                  ).replace(/\/+$/, ""),
              }
            : {}),
    };
}

function messageContentToText(content: unknown): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content
        .map((part) => {
            if (
                part &&
                typeof part === "object" &&
                "text" in part &&
                typeof part.text === "string"
            ) {
                return part.text;
            }
            return "";
        })
        .join("");
}

function toOllamaMessages(messages: BaseMessage[]) {
    return messages.map((message) => {
        const type = message.getType();
        const role =
            type === "system"
                ? ("system" as const)
                : type === "ai"
                  ? ("assistant" as const)
                  : ("user" as const);
        return {
            role,
            content: messageContentToText(message.content),
        };
    });
}

function toExternalMessages(messages: BaseMessage[]): ExternalChatMessage[] {
    return toOllamaMessages(messages);
}

function completeResponse(
    result: {
        content: string;
        inputTokens: number | null;
        outputTokens: number | null;
    }
) {
    return {
        content: result.content,
        usage_metadata: {
            input_tokens: result.inputTokens,
            output_tokens: result.outputTokens,
            total_tokens:
                result.inputTokens !== null && result.outputTokens !== null
                    ? result.inputTokens + result.outputTokens
                    : null,
        },
    };
}

function oneChunkModel(
    invoke: RecommendationChatModel["invoke"]
): RecommendationChatModel {
    return {
        invoke,
        async stream(messages) {
            const response = await invoke(messages);
            async function* oneChunk() {
                yield response;
            }
            return oneChunk();
        },
    };
}

function createOllamaModel(
    config: RecommendationModelConfig,
    options: ModelOptions
): RecommendationChatModel {
    const invoke = async (messages: BaseMessage[]) => {
        const result = await chatOllamaWithMetadata({
            model: config.model,
            baseUrl: config.baseUrl,
            messages: toOllamaMessages(messages),
            temperature: options.temperature,
            maxTokens: options.maxTokens,
            timeoutMs: options.timeoutMs,
        });
        return completeResponse(result);
    };

    return {
        invoke,
        stream: (messages) =>
            streamOllamaChat({
                model: config.model,
                baseUrl: config.baseUrl,
                messages: toOllamaMessages(messages),
                temperature: options.temperature,
                maxTokens: options.maxTokens,
                timeoutMs: options.timeoutMs,
            }),
    };
}

function createAnthropicModel(
    config: RecommendationModelConfig,
    options: ModelOptions,
    env: NodeJS.ProcessEnv
): RecommendationChatModel {
    const apiKey = readNonEmpty(env.ANTHROPIC_API_KEY);
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is required");
    return oneChunkModel(async (messages) =>
        completeResponse(
            await chatAnthropicWithMetadata({
                model: config.model,
                messages: toExternalMessages(messages),
                apiKey,
                baseUrl: config.baseUrl ?? DEFAULT_ANTHROPIC_BASE_URL,
                maxTokens: options.maxTokens,
                timeoutMs: options.timeoutMs,
            })
        )
    );
}

function createOpenRouterModel(
    config: RecommendationModelConfig,
    options: ModelOptions,
    env: NodeJS.ProcessEnv
): RecommendationChatModel {
    const apiKey = readNonEmpty(env.OPENROUTER_API_KEY);
    if (!apiKey) throw new Error("OPENROUTER_API_KEY is required");
    return oneChunkModel(async (messages) =>
        completeResponse(
            await chatOpenRouterWithMetadata({
                model: config.model,
                messages: toExternalMessages(messages),
                apiKey,
                baseUrl: config.baseUrl ?? DEFAULT_OPENROUTER_BASE_URL,
                maxTokens: options.maxTokens,
                timeoutMs: options.timeoutMs,
            })
        )
    );
}

function createGoogleModel(
    config: RecommendationModelConfig,
    options: ModelOptions,
    env: NodeJS.ProcessEnv
): RecommendationChatModel {
    const apiKey = readNonEmpty(env.GOOGLE_API_KEY) ?? readNonEmpty(env.GEMINI_API_KEY);
    if (!apiKey) {
        throw new Error("GOOGLE_API_KEY or GEMINI_API_KEY is required");
    }
    return oneChunkModel(async (messages) =>
        completeResponse(
            await chatGoogleWithMetadata({
                model: config.model,
                messages: toExternalMessages(messages),
                apiKey,
                baseUrl: config.baseUrl ?? DEFAULT_GOOGLE_BASE_URL,
                maxTokens: options.maxTokens,
                timeoutMs: options.timeoutMs,
            })
        )
    );
}

export function createRecommendationChatModel(
    role: RecommendationModelRole,
    options: ModelOptions = {},
    dependencies: FactoryDependencies = {}
): RecommendationChatModel {
    const config = resolveRecommendationModelConfig(
        role,
        dependencies.env ?? process.env
    );

    const env = dependencies.env ?? process.env;
    const openAIOptions = openAICompatibleOptions(config, options);
    const model =
        config.provider === "ollama"
            ? dependencies.createOllama?.(config, options) ??
              createOllamaModel(config, options)
            : config.provider === "anthropic"
              ? dependencies.createAnthropic?.(config, options) ??
                createAnthropicModel(config, options, env)
              : config.provider === "openrouter"
                ? dependencies.createOpenRouter?.(config, options) ??
                  createOpenRouterModel(config, options, env)
              : config.provider === "google"
                ? dependencies.createGoogle?.(config, options) ??
                  createGoogleModel(config, options, env)
                : dependencies.createOpenAI?.(config, openAIOptions) ??
                  (new ChatOpenAI({
                      model: config.model,
                      temperature: openAIOptions.temperature,
                      maxTokens: openAIOptions.maxTokens,
                      modelKwargs: openAIOptions.modelKwargs,
                      streaming: openAIOptions.streaming,
                      timeout: openAIOptions.timeoutMs,
                  }) as RecommendationChatModel);

    return instrumentRecommendationChatModel({ model, config });
}
