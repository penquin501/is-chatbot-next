import { z } from "zod";

import type {
    AdvisorMode,
    AdvisorSpecialist,
    CandidateFactSnapshot,
} from "../../../schema/recommendation-profile.schema.ts";

export const SPECIALIST_EVIDENCE_FIELDS = [
    "price",
    "year",
    "mileageKm",
    "bodyType",
    "brand",
    "model",
    "fuel",
    "transmission",
    "features",
    "highlights",
] as const;

const findingSchema = z
    .object({
        vehicleId: z.string().min(1),
        observation: z.string().min(1).max(1200),
        evidenceFields: z.array(z.enum(SPECIALIST_EVIDENCE_FIELDS)).max(10),
        kind: z.enum(["fact", "analysis", "needs_verification"]),
        tradeoff: z.string().min(1).max(800).nullable().optional().default(null),
        nextStep: z.string().min(1).max(800).optional().default(
            "ตรวจสอบข้อมูลของรถคันนี้เพิ่มเติมก่อนตัดสินใจ"
        ),
    })
    .strict();

const outputSchema = z
    .object({
        overview: z.string().min(1).max(3000),
        vehicleFindings: z.array(findingSchema).max(30),
        missingData: z.array(z.string().min(1).max(500)).max(15),
        followUpSuggestion: z.string().min(1).max(500).nullable(),
    })
    .strict();

export type SpecialistAnalysis = z.infer<typeof outputSchema>;

export type SpecialistRunResult = {
    specialist: AdvisorSpecialist;
    status: "completed" | "failed" | "insufficient_data";
    analysis: SpecialistAnalysis | null;
    latencyMs: number;
    promptVersion: string;
    errorCode: string | null;
    publicMessage: string | null;
};

export type AdvisorExecutionRequest = {
    sessionId: string;
    searchId: string;
    mode: AdvisorMode;
    specialists: AdvisorSpecialist[];
    question: string | null;
    operation: "analyze" | "retry" | "add_specialist";
};

export type AdvisorCandidateContext = {
    searchId: string;
    cycleId: string;
    profileSummary: string;
    candidates: AdvisorCandidateSnapshot[];
};

export type AdvisorCandidateSnapshot = CandidateFactSnapshot & {
    advisorRank?: number | null;
    rankingReason?: string;
    rankingStrengths?: string[];
    rankingTradeoffs?: string[];
    verificationItems?: string[];
};

const FACT_LABELS: Record<
    (typeof SPECIALIST_EVIDENCE_FIELDS)[number],
    string
> = {
    price: "ราคา",
    year: "ปีรถ",
    mileageKm: "เลขไมล์",
    bodyType: "ประเภทรถ",
    brand: "ยี่ห้อ",
    model: "รุ่น",
    fuel: "เชื้อเพลิง",
    transmission: "เกียร์",
    features: "อุปกรณ์",
    highlights: "จุดเด่น",
};

function extractJson(content: unknown): unknown {
    if (typeof content !== "string") return null;
    const text = content
        .trim()
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
    try {
        return JSON.parse(text);
    } catch {
        const start = text.indexOf("{");
        const end = text.lastIndexOf("}");
        if (start < 0 || end <= start) return null;
        try {
            return JSON.parse(text.slice(start, end + 1));
        } catch {
            return null;
        }
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(...values: unknown[]): string | null {
    for (const value of values) {
        if (typeof value === "string" && value.trim()) return value.trim();
    }
    return null;
}

const USER_FACING_REPLACEMENTS: Array<[RegExp, string]> = [
    [/mileage\s+missing/gi, "ยังไม่มีข้อมูลเลขไมล์"],
    [/service\s+history/gi, "ประวัติการบำรุงรักษา"],
    [/inspection\s+result/gi, "ผลตรวจสภาพรถ"],
    [/knownLimitations/gi, "ข้อจำกัดของข้อมูล"],
    [/D-segment/gi, "รถขนาดใหญ่"],
    [/รถ\s*sedan/gi, "รถเก๋ง"],
    [/รถ\s*SUV/gi, "รถอเนกประสงค์"],
    [/\bsedan\b/gi, "รถเก๋ง"],
    [/\bSUV\b/gi, "รถอเนกประสงค์"],
    [/\bmileageKm\b/gi, "เลขไมล์"],
    [/\bmissing\b/gi, "ยังไม่มีข้อมูล"],
];

export function sanitizeUserFacingText(text: string): string {
    return USER_FACING_REPLACEMENTS.reduce(
        (value, [pattern, replacement]) => value.replace(pattern, replacement),
        text
    );
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sanitizeVehicleText(
    text: string,
    candidate: CandidateFactSnapshot
): string {
    let sanitized = sanitizeUserFacingText(text);
    const title = candidate.title?.trim() || null;
    const brandModel = [candidate.brand, candidate.model]
        .filter(Boolean)
        .join(" ")
        .trim();
    const aliases = [
        brandModel && brandModel !== title ? brandModel : null,
        candidate.model && brandModel !== title ? candidate.model : null,
        candidate.brand && brandModel !== title ? candidate.brand : null,
    ]
        .filter((value): value is string => Boolean(value?.trim()))
        .sort((left, right) => right.length - left.length);

    const titleMarker = "__CANONICAL_VEHICLE_TITLE__";
    if (title) {
        sanitized = sanitized.replace(
            new RegExp(escapeRegExp(title), "gi"),
            titleMarker
        );
    }
    for (const alias of aliases) {
        sanitized = sanitized.replace(
            new RegExp(`\\b${escapeRegExp(alias)}\\b`, "gi"),
            "รถคันนี้"
        );
    }
    return title
        ? sanitized.replaceAll(titleMarker, title)
        : sanitized;
}

function sanitizeFindingText(
    finding: SpecialistAnalysis["vehicleFindings"][number],
    candidate: CandidateFactSnapshot
): SpecialistAnalysis["vehicleFindings"][number] {
    return {
        ...finding,
        observation: sanitizeVehicleText(finding.observation, candidate),
        tradeoff: finding.tradeoff
            ? sanitizeVehicleText(finding.tradeoff, candidate)
            : null,
        nextStep: sanitizeVehicleText(finding.nextStep, candidate),
    };
}

function normalizeSpecialistOutput(value: unknown): unknown {
    if (!isRecord(value)) return value;
    const rawFindings = Array.isArray(value.vehicleFindings)
        ? value.vehicleFindings
        : Array.isArray(value.findings)
          ? value.findings
          : Array.isArray(value.vehicles)
            ? value.vehicles
            : [];
    const vehicleFindings = rawFindings
        .filter(isRecord)
        .map((finding) => {
            const kind =
                finding.kind === "fact" ||
                finding.kind === "needs_verification"
                    ? finding.kind
                    : "analysis";
            return {
                vehicleId: nonEmptyString(
                    finding.vehicleId,
                    finding.carId
                ),
                observation: nonEmptyString(
                    finding.observation,
                    finding.advice,
                    finding.analysis,
                    finding.recommendation
                ),
                evidenceFields: Array.isArray(finding.evidenceFields)
                    ? finding.evidenceFields
                    : [],
                kind,
                tradeoff: nonEmptyString(
                    finding.tradeoff,
                    finding.tradeOff
                ),
                nextStep:
                    nonEmptyString(
                        finding.nextStep,
                        finding.action,
                        finding.checkNext
                    ) ??
                    "ตรวจสอบข้อมูลของรถคันนี้เพิ่มเติมก่อนตัดสินใจ",
            };
        });
    return {
        overview: nonEmptyString(value.overview, value.summary),
        vehicleFindings,
        missingData: Array.isArray(value.missingData)
            ? value.missingData.filter(
                  (item): item is string =>
                      typeof item === "string" && Boolean(item.trim())
              )
            : [],
        followUpSuggestion: nonEmptyString(
            value.followUpSuggestion,
            value.followUp
        ),
    };
}

function containsUnsupportedCertainty(text: string): boolean {
    return /(รับรอง|ยืนยันได้ว่า|แน่นอนว่า|ไม่มีชน|ไม่เคยชน|ไม่มีน้ำท่วม|ปลอดภัยแน่นอน|สภาพดีแน่นอน|เอกสารถูกต้องแน่นอน)/i.test(
        text
    );
}

function hasKnownValue(value: unknown): boolean {
    return Array.isArray(value)
        ? value.length > 0
        : value !== null && value !== undefined && value !== "";
}

function formatKnownFact(
    field: (typeof SPECIALIST_EVIDENCE_FIELDS)[number],
    value: CandidateFactSnapshot[typeof field]
): string {
    if (field === "price" && typeof value === "number") {
        return `ราคา ${value.toLocaleString("th-TH")} บาท`;
    }
    if (field === "year" && typeof value === "number") {
        return `ปีรถ ${value}`;
    }
    if (field === "mileageKm" && typeof value === "number") {
        return `เลขไมล์ ${value.toLocaleString("th-TH")} กม.`;
    }
    if (Array.isArray(value)) {
        return `${FACT_LABELS[field]} ${value.join(", ")}`;
    }
    return `${FACT_LABELS[field]} ${String(value)}`;
}

function groundFinding(
    finding: SpecialistAnalysis["vehicleFindings"][number],
    candidate: CandidateFactSnapshot
): SpecialistAnalysis["vehicleFindings"][number] {
    if (finding.kind !== "fact") return finding;

    const knownFields = finding.evidenceFields.filter((field) =>
        hasKnownValue(candidate[field])
    );
    const missingFields = finding.evidenceFields.filter(
        (field) => !hasKnownValue(candidate[field])
    );
    if (knownFields.length === 0) {
        return sanitizeFindingText({
            vehicleId: finding.vehicleId,
            observation: `${missingFields.map((field) => FACT_LABELS[field]).join(", ")} ยังไม่มีข้อมูลในระบบ`,
            evidenceFields: [],
            kind: "needs_verification",
            tradeoff: null,
            nextStep: "ตรวจสอบข้อมูลของรถคันนี้เพิ่มเติมก่อนตัดสินใจ",
        }, candidate);
    }

    const knownFacts = knownFields.map((field) =>
        formatKnownFact(field, candidate[field])
    );
    const missingNote =
        missingFields.length > 0
            ? `; ${missingFields.map((field) => FACT_LABELS[field]).join(", ")} ยังไม่มีข้อมูลในระบบ`
            : "";
    return sanitizeFindingText({
        ...finding,
        observation: `${knownFacts.join(" · ")}${missingNote}`,
        evidenceFields: knownFields,
    }, candidate);
}

/**
 * `missingData` ต้องเป็น "ช่องข้อมูลที่ระบบมีได้แต่ยังว่าง" เท่านั้น
 *
 * เดิม prompt ปล่อยให้เขียนอิสระ ผู้เชี่ยวชาญจึงขอข้อมูลที่ Car API ไม่เคยส่งมาเลย
 * (ประวัติอุบัติเหตุ · ภาระไฟแนนซ์ · ประวัติการซ่อมบำรุง — ไม่มีในสัญญา API
 * ดู docs/CAR_API_CONTRACT.md) กลายเป็นรายการที่ผู้ใช้ทำอะไรกับมันไม่ได้
 * และดันเนื้อหาที่ใช้ได้จริงตกไปท้ายรายงาน
 *
 * ที่นี่จึงเก็บเฉพาะรายการที่อ้างถึงช่องข้อมูลจริงและช่องนั้นว่างจริงในชุดรถที่ให้มา
 */
function groundMissingData(
    items: string[],
    candidates: CandidateFactSnapshot[]
): string[] {
    const emptyFields = SPECIALIST_EVIDENCE_FIELDS.filter((field) =>
        candidates.some((candidate) => !hasKnownValue(candidate[field]))
    );
    if (emptyFields.length === 0) return [];

    return items.filter((item) =>
        emptyFields.some(
            (field) =>
                item.includes(FACT_LABELS[field]) || item.includes(field)
        )
    );
}

export function validateSpecialistAnalysis(params: {
    content: unknown;
    candidates: CandidateFactSnapshot[];
}): SpecialistAnalysis | null {
    const parsed = outputSchema.safeParse(
        normalizeSpecialistOutput(extractJson(params.content))
    );
    if (!parsed.success) {
        console.warn(
            "specialist output schema rejected:",
            parsed.error.issues.map((issue) => ({
                code: issue.code,
                path: issue.path.join("."),
            }))
        );
        return null;
    }

    const candidatesById = new Map(
        params.candidates.map((candidate) => [candidate.carId, candidate])
    );
    const allText = [
        parsed.data.overview,
        ...parsed.data.vehicleFindings.map((item) => item.observation),
        ...parsed.data.missingData,
        parsed.data.followUpSuggestion ?? "",
    ].join("\n");
    if (containsUnsupportedCertainty(allText)) return null;
    if (
        parsed.data.vehicleFindings.some(
            (finding) =>
                !candidatesById.has(finding.vehicleId) ||
                (finding.kind === "fact" &&
                    finding.evidenceFields.length === 0)
        )
    ) {
        return null;
    }
    const findingIds = new Set(
        parsed.data.vehicleFindings.map((finding) => finding.vehicleId)
    );
    if (
        findingIds.size !== params.candidates.length ||
        params.candidates.some((candidate) => !findingIds.has(candidate.carId))
    ) {
        return null;
    }
    return {
        ...parsed.data,
        overview: sanitizeUserFacingText(parsed.data.overview),
        missingData: groundMissingData(
            parsed.data.missingData,
            params.candidates
        ).map(sanitizeUserFacingText),
        followUpSuggestion: parsed.data.followUpSuggestion
            ? sanitizeUserFacingText(parsed.data.followUpSuggestion)
            : null,
        vehicleFindings: parsed.data.vehicleFindings.map((finding) => {
            const candidate = candidatesById.get(finding.vehicleId)!;
            return finding.kind === "fact"
                ? groundFinding(finding, candidate)
                : sanitizeFindingText(finding, candidate);
        }),
    };
}
