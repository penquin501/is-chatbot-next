export interface OllamaChatMessage {
    role: "system" | "user" | "assistant"
    content: string
}

export interface OllamaChatOptions {
    model: string
    messages: OllamaChatMessage[]
    baseUrl?: string
    temperature?: number
    maxTokens?: number
    timeoutMs?: number
    /** ขนาดช่องรับข้อมูล (context window) — ไม่ส่งมา = คำนวณให้พอดีกับ prompt อัตโนมัติ */
    numCtx?: number
}

/**
 * Ollama เปิด context window ให้เพียง ~2,048 token เมื่อ request ไม่ระบุ num_ctx
 * แล้ว "ตัด prompt ส่วนเกินทิ้งเงียบๆ" โดยไม่มี error — วัดจริง 1 ส.ค. 2569:
 * prompt ยาว 17,894 token ถูกรับเข้าไปเพียง 2,050 token (หายไป 89%)
 * ทำให้โมเดลตอบโดยมองไม่เห็นข้อมูลรถเกือบทั้งหมด
 * ที่นี่จึงคำนวณ num_ctx ให้พอดีกับ prompt จริง โดยไม่เกินเพดานของโมเดลนั้น
 */
const MIN_CONTEXT_WINDOW = 4096
const CONTEXT_WINDOW_STEP = 1024
const REPLY_HEADROOM_TOKENS = 1024
/** วัดจริง: 42,476 ตัวอักษร = 17,894 token (≈2.37) → ใช้ 2 เพื่อประเมินสูงไว้ก่อน */
const CHARS_PER_TOKEN = 2
/** ใช้เมื่อถามเพดานของโมเดลไม่สำเร็จ — กันเปิด context ใหญ่เกินหน่วยความจำเครื่อง */
const UNKNOWN_LIMIT_CEILING = 16384

export function estimateOllamaContextWindow({
    promptChars,
    replyTokens = REPLY_HEADROOM_TOKENS,
    modelLimit,
}: {
    promptChars: number
    replyTokens?: number
    modelLimit?: number | null
}): number {
    const needed = Math.ceil(promptChars / CHARS_PER_TOKEN) + replyTokens
    const stepped =
        Math.ceil(Math.max(needed, MIN_CONTEXT_WINDOW) / CONTEXT_WINDOW_STEP) *
        CONTEXT_WINDOW_STEP
    const ceiling =
        typeof modelLimit === "number" && modelLimit > 0
            ? modelLimit
            : UNKNOWN_LIMIT_CEILING
    return Math.min(stepped, ceiling)
}

const contextLimitCache = new Map<string, number | null>()

/**
 * ถามเพดาน context ของโมเดลจาก Ollama เอง (`POST /api/show` →
 * `model_info["<arch>.context_length"]`) จึงไม่ต้องฮาร์ดโค้ดค่าของแต่ละรุ่น
 * cache ไว้ต่อ (model, baseUrl) เพื่อไม่ยิงซ้ำทุกครั้งที่คุย
 */
export async function fetchOllamaContextLimit(
    model: string,
    baseUrl: string
): Promise<number | null> {
    const cacheKey = `${baseUrl}::${model}`
    const cached = contextLimitCache.get(cacheKey)
    if (cached !== undefined) return cached

    let limit: number | null = null
    try {
        const res = await fetch(`${baseUrl}/api/show`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model }),
            signal: AbortSignal.timeout(10_000),
        })
        if (res.ok) {
            const data = await res.json()
            const info = data?.model_info
            if (info && typeof info === "object") {
                for (const [key, value] of Object.entries(info)) {
                    if (
                        key.endsWith(".context_length") &&
                        typeof value === "number" &&
                        value > 0
                    ) {
                        limit = value
                        break
                    }
                }
            }
        }
    } catch {
        limit = null // ถามไม่ได้ → ใช้เพดานสำรอง ไม่ทำให้ flow ล้ม
    }

    contextLimitCache.set(cacheKey, limit)
    return limit
}

async function resolveContextWindow(
    options: OllamaChatOptions,
    baseUrl: string
): Promise<number> {
    if (options.numCtx !== undefined) return options.numCtx

    const override = Number(process.env.OLLAMA_NUM_CTX)
    if (Number.isFinite(override) && override > 0) return Math.floor(override)

    const promptChars = options.messages.reduce(
        (sum, message) => sum + message.content.length,
        0
    )
    const modelLimit = await fetchOllamaContextLimit(options.model, baseUrl)
    const window = estimateOllamaContextWindow({
        promptChars,
        replyTokens: options.maxTokens,
        modelLimit,
    })

    const needed =
        Math.ceil(promptChars / CHARS_PER_TOKEN) +
        (options.maxTokens ?? REPLY_HEADROOM_TOKENS)
    if (needed > window) {
        // prompt ใหญ่กว่าเพดานจริงๆ → ยังถูกตัด แต่ต้องรู้ ไม่ใช่เงียบเหมือนเดิม
        console.warn(
            `Ollama prompt exceeds context window: model=${options.model} needed≈${needed} num_ctx=${window}`
        )
    }
    return window
}

export interface OllamaChatResult {
    content: string
    inputTokens: number | null
    outputTokens: number | null
}

/**
 * Ollama chat client แบบ minimal (fetch ตรง, เหตุผลเดียวกับ ollama-embeddings.ts —
 * @langchain/ollama ต้องการ @langchain/core ที่ใหม่กว่าที่โปรเจกต์ใช้อยู่)
 */
export async function chatOllamaWithMetadata(
    options: OllamaChatOptions
): Promise<OllamaChatResult> {
    const {
        model,
        messages,
        baseUrl = "http://localhost:11434",
        temperature,
        maxTokens,
        timeoutMs,
    } = options
    const numCtx = await resolveContextWindow(options, baseUrl)
    const res = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            model,
            messages,
            stream: false,
            options: {
                ...(temperature !== undefined ? { temperature } : {}),
                ...(maxTokens !== undefined ? { num_predict: maxTokens } : {}),
                num_ctx: numCtx,
            },
        }),
        signal: AbortSignal.timeout(timeoutMs ?? 120_000),
    })
    if (!res.ok) {
        throw new Error(`Ollama chat request failed: ${res.status} ${await res.text()}`)
    }
    const data = await res.json()
    return {
        content: data.message.content,
        inputTokens:
            typeof data.prompt_eval_count === "number"
                ? data.prompt_eval_count
                : null,
        outputTokens:
            typeof data.eval_count === "number" ? data.eval_count : null,
    }
}

export async function chatOllama(
    options: OllamaChatOptions
): Promise<string> {
    return (await chatOllamaWithMetadata(options)).content
}

export type OllamaChatStreamChunk = {
    content: string
    usage_metadata?: {
        input_tokens: number | null
        output_tokens: number | null
        total_tokens: number | null
    }
}

/**
 * เวอร์ชัน stream จริง (stream: true) ของ chatOllamaWithMetadata — Ollama ส่ง NDJSON
 * (1 JSON object ต่อบรรทัด) กลับมาทีละ token จนถึงบรรทัดสุดท้ายที่ done: true
 * (บรรทัดนั้นมี prompt_eval_count/eval_count ให้ใช้เป็น token usage)
 */
export async function streamOllamaChat(
    options: OllamaChatOptions
): Promise<AsyncIterable<OllamaChatStreamChunk>> {
    const {
        model,
        messages,
        baseUrl = "http://localhost:11434",
        temperature,
        maxTokens,
        timeoutMs,
    } = options
    const numCtx = await resolveContextWindow(options, baseUrl)
    const res = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            model,
            messages,
            stream: true,
            options: {
                ...(temperature !== undefined ? { temperature } : {}),
                ...(maxTokens !== undefined ? { num_predict: maxTokens } : {}),
                num_ctx: numCtx,
            },
        }),
        signal: AbortSignal.timeout(timeoutMs ?? 120_000),
    })
    if (!res.ok || !res.body) {
        throw new Error(`Ollama chat stream request failed: ${res.status} ${await res.text()}`)
    }

    async function* toChunks(): AsyncIterable<OllamaChatStreamChunk> {
        const reader = res.body!.getReader()
        const decoder = new TextDecoder()
        let buffer = ""
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split("\n")
            buffer = lines.pop() ?? "" // บรรทัดที่ยังไม่จบ เก็บไว้รอบหน้า
            for (const line of lines) {
                const trimmed = line.trim()
                if (!trimmed) continue
                const parsed = JSON.parse(trimmed)
                const content: string = parsed.message?.content ?? ""
                if (parsed.done) {
                    yield {
                        content,
                        usage_metadata: {
                            input_tokens:
                                typeof parsed.prompt_eval_count === "number"
                                    ? parsed.prompt_eval_count
                                    : null,
                            output_tokens:
                                typeof parsed.eval_count === "number"
                                    ? parsed.eval_count
                                    : null,
                            total_tokens:
                                typeof parsed.prompt_eval_count === "number" &&
                                typeof parsed.eval_count === "number"
                                    ? parsed.prompt_eval_count + parsed.eval_count
                                    : null,
                        },
                    }
                } else if (content) {
                    yield { content }
                }
            }
        }
    }

    return toChunks()
}
