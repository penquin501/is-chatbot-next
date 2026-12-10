import type { QueryResultRow } from "pg";

type Queryable = {
    query<T extends QueryResultRow = QueryResultRow>(
        text: string,
        values?: unknown[],
    ): Promise<{ rows: T[] }>;
};

export type ResearchEvidenceStatus = "supported" | "insufficient" | "not_run" | "not_applicable";

export type ResearchCase = {
    id: string;
    question: string;
    metric: string;
    sourceTables: string[];
    allowedClaim: string;
    requiredEvidence: string[];
};

const knownCases: Record<string, Omit<ResearchCase, "id">> = {
    "RC-01": { question: "ระบบเข้าใจ intent ถูกต้องหรือไม่", metric: "intent_accuracy_macro_f1", sourceTables: ["evaluation_artifacts"], allowedClaim: "คุณภาพ intent บนชุดทดสอบที่ระบุ", requiredEvidence: ["labeled evaluation results"] },
    "RC-02": { question: "ระบบสกัด requirement ได้ถูกและครบหรือไม่", metric: "profile_field_f1_completeness", sourceTables: ["evaluation_artifacts"], allowedClaim: "คุณภาพ profile extraction ตาม protocol", requiredEvidence: ["field-level labels"] },
    "RC-03": { question: "ระบบอธิบายอย่างโปร่งใสหรือไม่", metric: "grounding_transparency", sourceTables: ["evaluation_artifacts"], allowedClaim: "ระดับ grounding ในชุดประเมิน", requiredEvidence: ["review rubric"] },
    "RC-04": { question: "What-if ปลอดภัยและรักษา user control หรือไม่", metric: "profile_safety_user_control", sourceTables: ["evaluation_artifacts"], allowedClaim: "พฤติกรรมตาม safety protocol", requiredEvidence: ["scenario outcomes"] },
    "RC-05": { question: "Advisor มีหลักฐานรองรับหรือไม่", metric: "advisor_grounding", sourceTables: ["evaluation_artifacts"], allowedClaim: "ความ grounded ของ advisor", requiredEvidence: ["advisor rubric"] },
    "RC-06": { question: "local/cloud ให้ผลเปรียบเทียบกันได้หรือไม่", metric: "runtime_reproducibility", sourceTables: ["model_run_metrics"], allowedClaim: "ผลตาม environment ที่ตรวจจริง", requiredEvidence: ["local and cloud runs"] },
    "RC-07": { question: "มนุษย์กับ evaluator เห็นตรงกันหรือไม่", metric: "human_evaluator_agreement", sourceTables: ["evaluation_artifacts"], allowedClaim: "agreement ของผู้ประเมินตาม protocol", requiredEvidence: ["adjudication records"] },
    "RC-08": { question: "ระบบสังเคราะห์ข้อเสนอธุรกิจจาก evidence อย่างไร", metric: "evidence_backed_synthesis", sourceTables: ["business_evidence_claims"], allowedClaim: "traceable business synthesis", requiredEvidence: ["linked evidence records"] },
    "RC-09": { question: "inventory จริงพร้อมสำหรับการประเมินแค่ไหน", metric: "inventory_candidate_validity", sourceTables: ["business_inventory_snapshots"], allowedClaim: "ความพร้อมของ inventory evidence", requiredEvidence: ["inventory snapshots"] },
    "RC-10": { question: "Booking intent มีลักษณะอย่างไร", metric: "booking_intent_rate", sourceTables: ["business_dashboard_events"], allowedClaim: "simulated/customer booking intent เท่านั้น", requiredEvidence: ["eligible cycles", "booking events"] },
    "RC-11": { question: "model ใดเหมาะกับ role ใด", metric: "role_quality_cost_latency", sourceTables: ["model_run_metrics", "research_evidence_records"], allowedClaim: "ความเหมาะสมภายใต้ role/protocol ที่ทดสอบ", requiredEvidence: ["role quality", "cost", "latency"] },
};

export function researchCaseRegistry(): ResearchCase[] {
    return Array.from({ length: 35 }, (_, index) => {
        const id = `RC-${String(index + 1).padStart(2, "0")}`;
        const known = knownCases[id];
        return {
            id,
            question: known?.question ?? `คำถามวิจัย supporting claim ${id}`,
            metric: known?.metric ?? `research_metric_${id.toLowerCase()}`,
            sourceTables: known?.sourceTables ?? ["research_evidence_records"],
            allowedClaim: known?.allowedClaim ?? "พูดได้เฉพาะเมื่อ evidence record ผ่าน quality gate",
            requiredEvidence: known?.requiredEvidence ?? ["protocol-defined evidence"],
        };
    });
}

export function evaluateResearchEvidence(params: {
    researchCase: ResearchCase;
    recordCount: number;
    hasDenominator: boolean;
    hasSource: boolean;
    hasLimitation: boolean;
    hasBaseline?: boolean;
}): { status: ResearchEvidenceStatus; missingEvidence: string[] } {
    const missingEvidence: string[] = [];
    if (params.recordCount === 0) missingEvidence.push("evidence records");
    if (!params.hasDenominator) missingEvidence.push("denominator");
    if (!params.hasSource) missingEvidence.push("source reference");
    if (!params.hasLimitation) missingEvidence.push("limitation");
    if (["RC-06", "RC-07", "RC-11"].includes(params.researchCase.id) && !params.hasBaseline) {
        missingEvidence.push("baseline/comparison protocol");
    }
    return {
        status: missingEvidence.length === 0 ? "supported" : "insufficient",
        missingEvidence,
    };
}

export async function writeResearchEvidenceRecord(
    database: Queryable,
    params: {
        rcId: string;
        metricName: string;
        evidenceType: string;
        sourceTable: string;
        sourceRef: string;
        value: unknown;
        denominator: string | null;
        limitation: string;
        status: ResearchEvidenceStatus;
        protocolVersion: string;
    },
): Promise<void> {
    await database.query(
        `
        INSERT INTO public.research_evidence_records (
            rc_id, metric_name, evidence_type, source_table, source_ref,
            value, denominator, limitation, status, protocol_version
        ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10)
        ON CONFLICT (rc_id, metric_name, source_ref, protocol_version)
        DO UPDATE SET value = EXCLUDED.value, denominator = EXCLUDED.denominator,
                      limitation = EXCLUDED.limitation, status = EXCLUDED.status
        `,
        [params.rcId, params.metricName, params.evidenceType, params.sourceTable, params.sourceRef, JSON.stringify(params.value), params.denominator, params.limitation, params.status, params.protocolVersion],
    );
}
