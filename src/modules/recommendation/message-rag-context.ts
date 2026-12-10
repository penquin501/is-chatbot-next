export type MessageSearchHit = {
    content: string;
    metadata: Record<string, unknown>;
    score: number;
};

export type MessageSearch = (
    query: string,
    options: { k?: number; filter?: Record<string, unknown> }
) => Promise<MessageSearchHit[]>;

export async function buildRagContext(
    params: {
        query: string;
        sessionId: string;
        cycleId: string;
        allowLegacyWithoutCycleId: boolean;
        k?: number;
    },
    dependencies: { search: MessageSearch }
): Promise<string> {
    const limit = params.k ?? 3;
    const currentCycleHits = await dependencies.search(params.query, {
        k: limit,
        filter: {
            sessionId: params.sessionId,
            cycleId: params.cycleId,
        },
    });
    let legacyHits: MessageSearchHit[] = [];
    if (params.allowLegacyWithoutCycleId) {
        const legacyCandidates = await dependencies.search(params.query, {
            k: limit * 3,
            filter: { sessionId: params.sessionId },
        });
        legacyHits = legacyCandidates.filter(
            (hit) =>
                !("cycleId" in hit.metadata) ||
                hit.metadata.cycleId === null
        );
    }

    const seen = new Set<string>();
    const hits = [...currentCycleHits, ...legacyHits]
        .filter((hit) => {
            const key = `${String(hit.metadata.role)}\u0000${hit.content}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .slice(0, limit);

    if (hits.length === 0) return "";
    return hits
        .map((hit) => {
            const role =
                hit.metadata.role === "assistant" ? "ผู้ช่วย" : "ลูกค้า";
            return `- (${role}) ${hit.content}`;
        })
        .join("\n");
}

