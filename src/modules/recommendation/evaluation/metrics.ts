/**
 * Ranking metrics สำหรับ Phase 6 — Evaluation
 * รับ "relevance labels" ของผลลัพธ์ที่เรียงอันดับแล้ว (1 = relevant, 0 = ไม่)
 * + totalRelevant (จำนวน relevant ทั้งหมดใน inventory) สำหรับ recall/IDCG
 */

/** Precision@K = (relevant ใน top-K) / K */
export function precisionAtK(labels: number[], k: number): number {
    if (k <= 0) return 0;
    const hits = labels.slice(0, k).reduce((s, v) => s + v, 0);
    return hits / k;
}

/** Recall@K = (relevant ใน top-K) / (relevant ทั้งหมด) */
export function recallAtK(
    labels: number[],
    totalRelevant: number,
    k: number
): number {
    if (totalRelevant <= 0) return 0;
    const hits = labels.slice(0, k).reduce((s, v) => s + v, 0);
    return hits / totalRelevant;
}

/** NDCG@K = DCG@K / IDCG@K (binary gain) */
export function ndcgAtK(
    labels: number[],
    totalRelevant: number,
    k: number
): number {
    const dcg = labels
        .slice(0, k)
        .reduce((s, rel, i) => s + rel / Math.log2(i + 2), 0);

    const idealCount = Math.min(k, totalRelevant);
    let idcg = 0;
    for (let i = 0; i < idealCount; i++) idcg += 1 / Math.log2(i + 2);

    return idcg > 0 ? dcg / idcg : 0;
}

/** คำนวณทั้ง 3 metric ที่หลายค่า K พร้อมกัน */
export function computeMetrics(
    labels: number[],
    totalRelevant: number,
    ks: number[]
): Record<string, { precision: number; recall: number; ndcg: number }> {
    const out: Record<string, { precision: number; recall: number; ndcg: number }> = {};
    for (const k of ks) {
        out[`@${k}`] = {
            precision: precisionAtK(labels, k),
            recall: recallAtK(labels, totalRelevant, k),
            ndcg: ndcgAtK(labels, totalRelevant, k),
        };
    }
    return out;
}
