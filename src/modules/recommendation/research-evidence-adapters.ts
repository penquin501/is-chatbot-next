import type { QueryResultRow } from "pg";
import { evaluateResearchEvidence, researchCaseRegistry, writeResearchEvidenceRecord, type ResearchEvidenceStatus } from "./research-evidence-registry.ts";

type Queryable = { query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<{ rows: T[] }> };

export type ResearchAdapterInput = {
    rcId: string;
    metricName: string;
    evidenceType: string;
    sourceTable: string;
    sourceRef: string;
    value: unknown;
    recordCount: number;
    denominator: string | null;
    limitation: string;
    protocolVersion: string;
    hasBaseline?: boolean;
};

export function validateResearchAdapterInput(input: ResearchAdapterInput): { status: ResearchEvidenceStatus; missingEvidence: string[] } {
    const researchCase = researchCaseRegistry().find((item) => item.id === input.rcId);
    if (!researchCase) throw new Error(`unknown research case: ${input.rcId}`);
    return evaluateResearchEvidence({
        researchCase,
        recordCount: input.recordCount,
        hasDenominator: Boolean(input.denominator),
        hasSource: Boolean(input.sourceTable && input.sourceRef),
        hasLimitation: Boolean(input.limitation),
        hasBaseline: input.hasBaseline,
    });
}

export async function ingestResearchEvidence(
    database: Queryable,
    input: ResearchAdapterInput,
): Promise<{ status: ResearchEvidenceStatus; missingEvidence: string[] }> {
    const gate = validateResearchAdapterInput(input);
    await writeResearchEvidenceRecord(database, {
        ...input,
        status: gate.status,
    });
    return gate;
}

export async function ingestResearchEvidenceBatch(
    database: Queryable,
    inputs: ResearchAdapterInput[],
) {
    const results = [];
    for (const input of inputs) {
        results.push({ input, gate: await ingestResearchEvidence(database, input) });
    }
    return results;
}

export function buildEvaluationAdapterInput(params: {
    rcId: string;
    metricName: string;
    sourceTable: string;
    sourceRef: string;
    value: unknown;
    recordCount: number;
    denominator?: string | null;
    evidenceType?: string;
    limitation?: string;
    protocolVersion?: string;
    hasBaseline?: boolean;
}): ResearchAdapterInput {
    return {
        rcId: params.rcId,
        metricName: params.metricName,
        evidenceType: params.evidenceType ?? "historical",
        sourceTable: params.sourceTable,
        sourceRef: params.sourceRef,
        value: params.value,
        recordCount: params.recordCount,
        denominator: params.denominator ?? null,
        limitation: params.limitation ?? "ผลนี้ใช้ได้เฉพาะ protocol และ dataset ที่ระบุ",
        protocolVersion: params.protocolVersion ?? "research-adapter-v1",
        hasBaseline: params.hasBaseline,
    };
}
