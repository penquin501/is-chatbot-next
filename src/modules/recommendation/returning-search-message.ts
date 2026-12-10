export const RETURNING_SEARCH_MESSAGES = [
    "ดูตัวเลือกเดิมต่อ",
    "อยากดูตัวเลือกตามที่คุยกันไว้ต่อ",
    "ช่วยแนะนำรถตามที่คุยกันไว้ต่อ",
    "ขอดูรถที่ตรงกับข้อมูลที่ให้ไว้",
] as const;

export function isReturningSearchMessage(message: string): boolean {
    const normalized = message.trim().replace(/\s+/g, " ");
    return RETURNING_SEARCH_MESSAGES.some(
        (candidate) => candidate === normalized
    );
}

function stableHash(value: string): number {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
        hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
    }
    return hash;
}

/**
 * Varies the synthetic user action between sessions without assigning a
 * gendered polite particle or making repeated clicks in one session unstable.
 */
export function selectReturningSearchMessage(sessionId: string): string {
    return RETURNING_SEARCH_MESSAGES[
        stableHash(sessionId) % RETURNING_SEARCH_MESSAGES.length
    ];
}
