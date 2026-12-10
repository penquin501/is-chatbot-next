type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalized(value: string): string {
    return value.trim().replace(/\s+/g, "").toLocaleLowerCase("th-TH");
}

function hasFactor(preferences: unknown[], factor: string): boolean {
    return preferences.some(
        (item) =>
            isRecord(item) &&
            typeof item.factor === "string" &&
            normalized(item.factor) === factor
    );
}

export function isExplicitEqualPriceMileagePreference(
    message: string
): boolean {
    const text = normalized(message);
    const mentionsPrice = text.includes("ราคา");
    const mentionsMileage =
        text.includes("เลขไมล์") || text.includes("ระยะทาง");
    const marksImportance =
        text.includes("สำคัญ") ||
        text.includes("เน้น") ||
        text.includes("ให้ความสำคัญ");
    const negatesImportance =
        text.includes("ไม่สำคัญ") || text.includes("ไม่ได้สำคัญ");
    const ranksImportance =
        text.includes("เป็นหลัก") || text.includes("รอง");

    return (
        mentionsPrice &&
        mentionsMileage &&
        marksImportance &&
        !negatesImportance &&
        !ranksImportance
    );
}

export function buildEqualPriceMileagePreferenceProposal(
    message: string,
    legacyCriteria: JsonRecord
): JsonRecord {
    const evidenceText = message.trim();
    return {
        conversationAction: "provide_info",
        changes: [],
        usageContext: [],
        concerns: [],
        mustHave: [],
        preferences: [
            {
                factor: "price",
                rawWeight: null,
                importance: "equal",
                source: "explicit",
                evidenceText,
                reason: "ผู้ใช้ระบุว่าราคาเป็นปัจจัยสำคัญโดยไม่จัดลำดับ",
            },
            {
                factor: "mileage",
                rawWeight: null,
                importance: "equal",
                source: "explicit",
                evidenceText,
                reason: "ผู้ใช้ระบุว่าเลขไมล์เป็นปัจจัยสำคัญโดยไม่จัดลำดับ",
            },
        ],
        importanceResolution: "equal",
        importanceRelation: {
            type: "equal",
            emphasizedFactors: ["price", "mileage"],
            deemphasizedFactors: [],
            complete: true,
            evidenceText,
            reason: "ผู้ใช้ระบุว่าราคาและเลขไมล์สำคัญเท่ากัน",
        },
        skippedQuestionKey: null,
        longTermPreferenceAction: null,
        legacyCriteria,
    };
}

/**
 * Recovers only the unambiguous equal-importance case. Relative priorities
 * remain the model's responsibility because their numeric distance must come
 * from the user's language rather than a hard-coded ratio.
 */
export function recoverExplicitRankingPreferences(
    message: string,
    input: unknown
): unknown {
    if (
        !isRecord(input) ||
        !isExplicitEqualPriceMileagePreference(message)
    ) {
        return input;
    }

    const importanceResolution = input.importanceResolution;
    if (
        importanceResolution === "ranked" ||
        normalized(message).includes("เป็นหลัก") ||
        normalized(message).includes("รอง")
    ) {
        return input;
    }

    const preferences = Array.isArray(input.preferences)
        ? [...input.preferences]
        : [];
    const deterministic = buildEqualPriceMileagePreferenceProposal(
        message,
        {}
    );
    const recovered = (deterministic.preferences as unknown[]).filter(
        (item) =>
            isRecord(item) &&
            typeof item.factor === "string" &&
            !hasFactor(preferences, item.factor)
    );

    const concerns = Array.isArray(input.concerns)
        ? input.concerns.filter((item) => {
              if (!isRecord(item) || typeof item.evidenceText !== "string")
                  return true;
              const evidence = normalized(item.evidenceText);
              return !(
                  evidence.includes("สำคัญ") &&
                  evidence.includes("ราคา") &&
                  (evidence.includes("เลขไมล์") ||
                      evidence.includes("ระยะทาง"))
              );
          })
        : [];

    return {
        ...input,
        concerns,
        preferences: [...preferences, ...recovered],
        importanceResolution: "equal",
    };
}
