type JsonRecord = Record<string, unknown>;

const KNOWN_BRANDS = [
    "honda",
    "toyota",
    "mazda",
    "nissan",
    "mitsubishi",
    "isuzu",
    "ford",
    "suzuki",
    "subaru",
    "chevrolet",
    "bmw",
    "audi",
    "volvo",
    "hyundai",
    "kia",
    "mg",
] as const;

const BODY_TYPES: Array<{ value: string; pattern: RegExp }> = [
    { value: "sedan", pattern: /(sedan|รถเก๋ง|ซีดาน)/i },
    { value: "suv", pattern: /\bsuv\b/i },
    { value: "pickup-truck", pattern: /(pickup|รถกระบะ|กระบะ)/i },
    { value: "mpv", pattern: /\bmpv\b/i },
    { value: "hatchback", pattern: /(hatchback|แฮตช์แบ็ก)/i },
];

const BUDGET_MAX_PATTERN =
    /งบ(?:ประมาณ)?\s*(?:ไม่เกิน|สูงสุด(?:ไม่เกิน)?|ได้ถึง)?\s*(\d[\d,]*)\s*(?:บาท)?/i;

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function explicitPreferredBrand(
    message: string
): { value: string; evidenceText: string } | null {
    for (const brand of KNOWN_BRANDS) {
        const rejected = new RegExp(
            `(?:ไม่|ไม่ได้|ไม่ค่อย)\\s*(?:ชอบ|สนใจ|อยากได้|เล็ง|เอา)\\s*${brand}`,
            "i"
        ).test(message);
        if (rejected) continue;

        const match = message.match(
            new RegExp(`(?:ชอบ|สนใจ|อยากได้|เล็ง)\\s*(${brand})`, "i")
        );
        if (match?.[1]) {
            return {
                value: brand,
                evidenceText: match[1],
            };
        }
    }

    return null;
}

function explicitBodyType(
    message: string
): { value: string; evidenceText: string } | null {
    for (const bodyType of BODY_TYPES) {
        const match = message.match(bodyType.pattern);
        if (match?.[0]) {
            return {
                value: bodyType.value,
                evidenceText: match[0],
            };
        }
    }

    return null;
}

export function hasExplicitCoreCriteria(message: string): boolean {
    return (
        BUDGET_MAX_PATTERN.test(message) ||
        explicitPreferredBrand(message) !== null ||
        explicitBodyType(message) !== null
    );
}

export function recoverExplicitCoreCriteria(
    message: string,
    input: unknown
): unknown {
    if (!isRecord(input) || !isRecord(input.legacyCriteria)) {
        return input;
    }

    const changes = Array.isArray(input.changes) ? [...input.changes] : [];
    const changedFields = new Set(
        changes.flatMap((change) =>
            isRecord(change) && typeof change.field === "string"
                ? [change.field]
                : []
        )
    );
    const legacyCriteria = { ...input.legacyCriteria };

    const budgetMatch = message.match(BUDGET_MAX_PATTERN);
    if (budgetMatch?.[1]) {
        const budgetMax = Number(budgetMatch[1].replaceAll(",", ""));
        if (
            Number.isFinite(budgetMax) &&
            budgetMax >= 0 &&
            legacyCriteria.budgetMax === null
        ) {
            legacyCriteria.budgetMax = budgetMax;
            if (!changedFields.has("budgetMax")) {
                changes.push({
                    operation: "add",
                    field: "budgetMax",
                    previousValue: null,
                    value: budgetMax,
                    source: "explicit",
                    evidenceText: budgetMatch[0].trim(),
                    reason: "ผู้ใช้ระบุงบสูงสุดอย่างชัดเจน",
                });
            }
        }
    }

    const brand = explicitPreferredBrand(message);
    if (
        brand &&
        Array.isArray(legacyCriteria.preferredBrands) &&
        legacyCriteria.preferredBrands.length === 0
    ) {
        legacyCriteria.preferredBrands = [brand.value];
        if (!changedFields.has("preferredBrands")) {
            changes.push({
                operation: "add",
                field: "preferredBrands",
                previousValue: null,
                value: [brand.value],
                source: "explicit",
                evidenceText: brand.evidenceText,
                reason: "ผู้ใช้ระบุยี่ห้อที่สนใจอย่างชัดเจน",
            });
        }
    }

    const bodyType = explicitBodyType(message);
    if (
        bodyType &&
        Array.isArray(legacyCriteria.preferredBodyTypes) &&
        legacyCriteria.preferredBodyTypes.length === 0
    ) {
        legacyCriteria.preferredBodyTypes = [bodyType.value];
        if (!changedFields.has("preferredBodyTypes")) {
            changes.push({
                operation: "add",
                field: "preferredBodyTypes",
                previousValue: null,
                value: [bodyType.value],
                source: "explicit",
                evidenceText: bodyType.evidenceText,
                reason: "ผู้ใช้ระบุประเภทรถอย่างชัดเจน",
            });
        }
    }

    return {
        ...input,
        changes,
        legacyCriteria,
    };
}
