import {
    extractedFactSchema,
    extractedMustHaveSchema,
    extractedPreferenceSchema,
    importanceRelationSchema,
    interpretationClarificationSchema,
    profileChangeSchema,
    type ProfileExtractionProposal,
} from "./profile-extraction-result.schema.ts";
import { isExplicitSearchWithCurrentProfile } from "./explicit-search-action.ts";
import { normalizeBrand } from "./profile-normalizer.ts";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizedText(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("th-TH");
}

function hasExactEvidence(message: string, value: unknown): boolean {
    if (!isRecord(value) || typeof value.evidenceText !== "string") {
        return false;
    }
    const evidence = normalizedText(value.evidenceText);
    return Boolean(evidence) && normalizedText(message).includes(evidence);
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function textContainsBrand(text: string, value: string): boolean {
    const brand = normalizeBrand(value);
    if (!brand) return false;

    return new RegExp(
        `(?:^|[^\\p{L}\\p{N}])${escapeRegExp(brand)}(?:$|[^\\p{L}\\p{N}])`,
        "iu"
    ).test(normalizedText(text));
}

function cleanProfileChange(item: JsonRecord): unknown {
    const cleaned = { ...item };
    delete cleaned.importanceResolution;

    const isExplicitBrandChange =
        cleaned.source === "explicit" &&
        (cleaned.field === "preferredBrands" ||
            cleaned.field === "avoidBrands");
    if (!isExplicitBrandChange || typeof cleaned.evidenceText !== "string") {
        return cleaned;
    }

    const values = Array.isArray(cleaned.value)
        ? cleaned.value
        : [cleaned.value];
    const supported = values.filter(
        (value): value is string =>
            typeof value === "string" &&
            textContainsBrand(cleaned.evidenceText as string, value)
    );

    if (supported.length === 0) return null;
    cleaned.value = Array.isArray(cleaned.value) ? supported : supported[0];
    return cleaned;
}

function validItems<T>(
    message: string,
    value: unknown,
    schema: { safeParse(input: unknown): { success: boolean; data?: T } },
    clean: (item: JsonRecord) => unknown = (item) => item
): T[] {
    if (!Array.isArray(value)) return [];

    return value.flatMap((item) => {
        if (!isRecord(item) || !hasExactEvidence(message, item)) return [];
        const parsed = schema.safeParse(clean(item));
        return parsed.success && parsed.data ? [parsed.data] : [];
    });
}

type SanitizedProfileChange = ProfileExtractionProposal["changes"][number];

/**
 * The model owns the language interpretation, while the server owns the
 * profile invariant. An explicitly added preferred/avoided brand cannot
 * remain in the opposite list during the same turn.
 */
function addBrandPolarityRemovals(
    changes: SanitizedProfileChange[]
): SanitizedProfileChange[] {
    return changes.flatMap((change) => {
        const isExplicitBrandSelection =
            change.source === "explicit" &&
            (change.operation === "add" || change.operation === "update") &&
            (change.field === "preferredBrands" ||
                change.field === "avoidBrands");
        if (!isExplicitBrandSelection) return [change];

        const oppositeField =
            change.field === "preferredBrands"
                ? "avoidBrands"
                : "preferredBrands";
        return [
            {
                operation: "remove",
                field: oppositeField,
                previousValue: null,
                value: change.value,
                source: "explicit",
                evidenceText: change.evidenceText,
                reason: "ยี่ห้อเดียวกันต้องไม่อยู่ทั้งรายการสนใจและไม่ต้องการ",
            },
            change,
        ];
    });
}

/**
 * Model output is untrusted. Keep the final schema strict, but discard only
 * malformed or evidence-free model items so one bad item cannot fail a turn.
 * Deterministic recovery runs afterwards and may restore explicit core facts.
 */
export function sanitizeModelProposal(message: string, input: unknown): unknown {
    const source = isRecord(input) ? input : {};
    const nestedImportance = Array.isArray(source.changes)
        ? source.changes.find(
              (item) =>
                  isRecord(item) &&
                  typeof item.importanceResolution === "string"
          )
        : undefined;
    const importanceCandidate =
        source.importanceResolution ??
        (isRecord(nestedImportance)
            ? nestedImportance.importanceResolution
            : undefined);
    const importanceResolution = [
        "ranked",
        "equal",
        "unresolved",
        "not_applicable",
    ].includes(String(importanceCandidate))
        ? importanceCandidate
        : "not_applicable";
    const legacy = isRecord(source.legacyCriteria)
        ? source.legacyCriteria
        : {};
    const modelConversationAction = [
        "provide_info",
        "search_now",
        "skip",
        "no_change",
    ].includes(String(source.conversationAction))
        ? source.conversationAction
        : "provide_info";
    const conversationAction = isExplicitSearchWithCurrentProfile(message)
        ? "search_now"
        : modelConversationAction;
    const scenarioIntent = [
        "none",
        "start_or_update",
        "accept_all",
        "accept_partial",
        "discard",
        "clarify_partial",
    ].includes(String(source.scenarioIntent))
        ? source.scenarioIntent
        : undefined;
    const clarificationCandidate =
        source.clarification === null
            ? null
            : isRecord(source.clarification) &&
                hasExactEvidence(message, source.clarification)
              ? interpretationClarificationSchema.safeParse(
                    source.clarification
                )
              : undefined;
    const longTermCandidate =
        isRecord(source.longTermPreferenceAction) &&
        hasExactEvidence(message, source.longTermPreferenceAction)
            ? source.longTermPreferenceAction
            : null;
    const importanceRelationCandidate =
        isRecord(source.importanceRelation) &&
        hasExactEvidence(message, source.importanceRelation)
            ? importanceRelationSchema.safeParse(source.importanceRelation)
            : null;
    const changes = addBrandPolarityRemovals(
        validItems(
            message,
            source.changes,
            profileChangeSchema,
            cleanProfileChange
        )
    );
    const proposedExplicitBrandFields = new Set(
        Array.isArray(source.changes)
            ? source.changes.flatMap((item) =>
                  isRecord(item) &&
                  item.source === "explicit" &&
                  (item.field === "preferredBrands" ||
                      item.field === "avoidBrands")
                      ? [item.field]
                      : []
              )
            : []
    );
    const sanitizeLegacyBrands = (field: string, value: unknown): string[] => {
        if (!Array.isArray(value)) return [];
        const brands = value.filter(
            (item): item is string => typeof item === "string"
        );
        return proposedExplicitBrandFields.has(field)
            ? brands.filter((brand) => textContainsBrand(message, brand))
            : brands;
    };

    return {
        conversationAction,
        ...(scenarioIntent ? { scenarioIntent } : {}),
        ...(clarificationCandidate === null
            ? { clarification: null }
            : clarificationCandidate?.success === true
              ? { clarification: clarificationCandidate.data }
              : {}),
        changes,
        usageContext: validItems(
            message,
            source.usageContext,
            extractedFactSchema
        ),
        concerns: validItems(message, source.concerns, extractedFactSchema),
        mustHave: validItems(
            message,
            source.mustHave,
            extractedMustHaveSchema
        ),
        preferences: validItems(
            message,
            source.preferences,
            extractedPreferenceSchema
        ),
        importanceResolution,
        importanceRelation:
            importanceRelationCandidate?.success === true
                ? importanceRelationCandidate.data
                : null,
        skippedQuestionKey:
            typeof source.skippedQuestionKey === "string" &&
            source.skippedQuestionKey.trim()
                ? source.skippedQuestionKey
                : null,
        longTermPreferenceAction: longTermCandidate,
        legacyCriteria: {
            budgetMin:
                typeof legacy.budgetMin === "number" ? legacy.budgetMin : null,
            budgetMax:
                typeof legacy.budgetMax === "number" ? legacy.budgetMax : null,
            preferredBrands: sanitizeLegacyBrands(
                "preferredBrands",
                legacy.preferredBrands
            ),
            avoidBrands: sanitizeLegacyBrands(
                "avoidBrands",
                legacy.avoidBrands
            ),
            preferredBodyTypes: Array.isArray(legacy.preferredBodyTypes)
                ? legacy.preferredBodyTypes.filter(
                      (item): item is string => typeof item === "string"
                  )
                : [],
            yearMin: typeof legacy.yearMin === "number" ? legacy.yearMin : null,
            yearMax: typeof legacy.yearMax === "number" ? legacy.yearMax : null,
            transmission:
                legacy.transmission === "auto" ||
                legacy.transmission === "manual"
                    ? legacy.transmission
                    : null,
            maxMileage:
                typeof legacy.maxMileage === "number"
                    ? legacy.maxMileage
                    : null,
        },
    };
}
