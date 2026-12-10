import { Embeddings, type EmbeddingsParams } from "@langchain/core/embeddings"

interface OllamaEmbeddingsParams extends EmbeddingsParams {
    model: string
    baseUrl?: string
}

/**
 * Ollama embeddings client แบบ minimal (ไม่ผ่าน @langchain/ollama)
 * เพราะ @langchain/ollama เวอร์ชันล่าสุดต้องการ @langchain/core ที่ใหม่กว่าที่โปรเจกต์นี้ใช้อยู่
 */
export class OllamaEmbeddings extends Embeddings {
    model: string
    baseUrl: string

    constructor(params: OllamaEmbeddingsParams) {
        super(params)
        this.model = params.model
        this.baseUrl = params.baseUrl || "http://localhost:11434"
    }

    async embedDocuments(documents: string[]): Promise<number[][]> {
        const BATCH_SIZE = 16
        const embeddings: number[][] = []

        for (let i = 0; i < documents.length; i += BATCH_SIZE) {
            const batch = documents.slice(i, i + BATCH_SIZE)
            const res = await fetch(`${this.baseUrl}/api/embed`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ model: this.model, input: batch }),
            })
            if (!res.ok) {
                throw new Error(`Ollama embed request failed: ${res.status} ${await res.text()}`)
            }
            const data = await res.json()
            embeddings.push(...data.embeddings)
        }

        return embeddings
    }

    async embedQuery(document: string): Promise<number[]> {
        const [embedding] = await this.embedDocuments([document])
        return embedding
    }
}
