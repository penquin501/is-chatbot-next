import { z } from "zod";

const SOURCE_STATUSES = ["explicit", "inferred"] as const;

const EVIDENCE_BASED_FIELDS = [
    "budgetMin",
    "budgetMax",
    "preferredBrands",
    "avoidBrands",
    "preferredBodyTypes",
    "yearMin",
    "yearMax",
    "transmission",
    "maxMileage",
    "usageContext",
    "concerns",
    "confirmedPreferences",
    "communicationPreferences",
    "appearanceFeedback",
    "mustHave",
    "preferences",
] as const;

export const profileChangeSchema = z
    .object({
        operation: z.enum(["add", "update", "remove", "reject"]),
        field: z.enum(EVIDENCE_BASED_FIELDS),
        previousValue: z.unknown().nullable().optional().default(null),
        value: z.unknown(),
        source: z.enum(SOURCE_STATUSES),
        evidenceText: z.string().min(1),
        reason: z.string().min(1),
    })
    .strict();

export const extractedFactSchema = z
    .object({
        value: z.string().min(1),
        source: z.enum(SOURCE_STATUSES),
        evidenceText: z.string().min(1),
        reason: z.string().min(1),
    })
    .strict();

export const extractedMustHaveSchema = z
    .object({
        factor: z.string().min(1),
        expectedValue: z.unknown(),
        source: z.literal("explicit"),
        evidenceText: z.string().min(1),
        reason: z.string().min(1),
    })
    .strict();

export const extractedPreferenceSchema = z
    .object({
        factor: z.string().min(1),
        rawWeight: z.number().min(0).max(1).nullable(),
        importance: z.enum(["primary", "high", "secondary", "equal", "unclear"]),
        source: z.enum(SOURCE_STATUSES),
        evidenceText: z.string().min(1),
        reason: z.string().min(1),
    })
    .strict();

export const importanceRelationSchema = z
    .object({
        type: z.enum(["absolute_priority", "relative", "equal"]),
        emphasizedFactors: z.array(z.string().min(1)),
        deemphasizedFactors: z.array(z.string().min(1)),
        complete: z.boolean(),
        evidenceText: z.string().min(1),
        reason: z.string().min(1),
    })
    .strict();

const legacyCriteriaSchema = z
    .object({
        budgetMin: z.number().nonnegative().nullable(),
        budgetMax: z.number().nonnegative().nullable(),
        preferredBrands: z.array(z.string()),
        avoidBrands: z.array(z.string()),
        preferredBodyTypes: z.array(z.string()),
        yearMin: z.number().nullable(),
        yearMax: z.number().nullable(),
        transmission: z.enum(["auto", "manual"]).nullable(),
        maxMileage: z.number().nonnegative().nullable(),
    })
    .strict();

const longTermPreferenceActionSchema = z
    .object({
        action: z.enum(["suggest", "accept", "decline_cycle", "delete", "skip"]),
        value: z.string().min(1),
        evidenceText: z.string().min(1),
        reason: z.string().min(1),
    })
    .strict();

export const interpretationClarificationSchema = z
    .object({
        topic: z.enum([
            "budget",
            "mileage",
            "year",
            "transmission",
            "brand",
            "body_type",
            "scenario_action",
            "other",
        ]),
        evidenceText: z.string().min(1),
        reason: z.string().min(1),
    })
    .strict();

export const profileExtractionProposalSchema = z
    .object({
        conversationAction: z.enum([
            "provide_info",
            "search_now",
            "skip",
            "no_change",
        ]),
        scenarioIntent: z
            .enum([
                "none",
                "start_or_update",
                "accept_all",
                "accept_partial",
                "discard",
                "clarify_partial",
            ])
            .optional()
            .default("none"),
        clarification: interpretationClarificationSchema
            .nullable()
            .optional()
            .default(null),
        changes: z.array(profileChangeSchema),
        usageContext: z.array(extractedFactSchema),
        concerns: z.array(extractedFactSchema),
        mustHave: z.array(extractedMustHaveSchema),
        preferences: z.array(extractedPreferenceSchema),
        importanceResolution: z.enum([
            "ranked",
            "equal",
            "unresolved",
            "not_applicable",
        ]),
        importanceRelation: importanceRelationSchema.nullable().default(null),
        skippedQuestionKey: z.string().min(1).nullable(),
        longTermPreferenceAction: longTermPreferenceActionSchema
            .nullable()
            .optional()
            .default(null),
        legacyCriteria: legacyCriteriaSchema,
    })
    .strict();

export type ProfileExtractionProposal = z.infer<
    typeof profileExtractionProposalSchema
>;

export type NormalizedPreference = ProfileExtractionProposal["preferences"][number] & {
    weight: number | null;
};

export type ValidatedProfileExtraction = Omit<
    ProfileExtractionProposal,
    "preferences"
> & {
    preferences: NormalizedPreference[];
    rankingMode: "personalized" | "equal_weight" | "comparison_only";
};

export class ProfileExtractionValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ProfileExtractionValidationError";
    }
}

function normalizedText(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("th-TH");
}

function assertEvidenceExists(
    userMessage: string,
    evidenceText: string,
    label: string
): void {
    const message = normalizedText(userMessage);
    const evidence = normalizedText(evidenceText);

    if (!evidence || !message.includes(evidence)) {
        throw new ProfileExtractionValidationError(
            `${label} evidence must be an exact excerpt from the user message`
        );
    }
}

function normalizeWeights(
    proposal: ProfileExtractionProposal,
    requireImportanceRelation: boolean
): Pick<ValidatedProfileExtraction, "preferences" | "rankingMode"> {
    const preferences = proposal.preferences;

    if (preferences.length === 0) {
        return { preferences: [], rankingMode: "comparison_only" };
    }

    const relation = proposal.importanceRelation;
    const structurallyCompleteRelation =
        relation !== null &&
        relation.complete &&
        (relation.type === "absolute_priority"
            ? relation.emphasizedFactors.length > 0
            : relation.type === "relative"
              ? relation.emphasizedFactors.length > 0 &&
                relation.deemphasizedFactors.length > 0
              : relation.type === "equal"
                ? relation.emphasizedFactors.length >= 2
                : false);

    if (proposal.importanceResolution === "equal") {
        if (requireImportanceRelation && !structurallyCompleteRelation) {
            return {
                preferences: preferences.map((preference) => ({
                    ...preference,
                    weight: null,
                })),
                rankingMode: "comparison_only",
            };
        }
        const weight = 1 / preferences.length;
        return {
            preferences: preferences.map((preference) => ({
                ...preference,
                weight,
            })),
            rankingMode: "equal_weight",
        };
    }

    const rankedIsComplete =
        proposal.importanceResolution === "ranked" &&
        (!requireImportanceRelation || structurallyCompleteRelation);

    if (
        !rankedIsComplete ||
        preferences.some((preference) => preference.rawWeight === null)
    ) {
        return {
            preferences: preferences.map((preference) => ({
                ...preference,
                weight: null,
            })),
            rankingMode: "comparison_only",
        };
    }

    const total = preferences.reduce(
        (sum, preference) => sum + (preference.rawWeight ?? 0),
        0
    );

    if (total <= 0) {
        throw new ProfileExtractionValidationError(
            "ranked preferences must contain a positive total rawWeight"
        );
    }

    return {
        preferences: preferences.map((preference) => ({
            ...preference,
            weight: (preference.rawWeight ?? 0) / total,
        })),
        rankingMode: "personalized",
    };
}

export function validateProfileExtractionProposal(
    userMessage: string,
    input: unknown,
    options: {
        allowedLongTermPreferences?: string[];
        requireImportanceRelation?: boolean;
        requireInterpretationContract?: boolean;
    } = {}
): ValidatedProfileExtraction {
    if (options.requireInterpretationContract) {
        const record =
            typeof input === "object" && input !== null && !Array.isArray(input)
                ? (input as Record<string, unknown>)
                : null;
        if (
            !record ||
            !("scenarioIntent" in record) ||
            !("clarification" in record)
        ) {
            throw new ProfileExtractionValidationError(
                "model output must include scenarioIntent and clarification"
            );
        }
    }
    const proposal = profileExtractionProposalSchema.parse(input);

    proposal.changes.forEach((change, index) =>
        assertEvidenceExists(userMessage, change.evidenceText, `changes[${index}]`)
    );
    if (proposal.clarification) {
        assertEvidenceExists(
            userMessage,
            proposal.clarification.evidenceText,
            "clarification"
        );
    }
    proposal.usageContext.forEach((fact, index) =>
        assertEvidenceExists(
            userMessage,
            fact.evidenceText,
            `usageContext[${index}]`
        )
    );
    proposal.concerns.forEach((fact, index) =>
        assertEvidenceExists(userMessage, fact.evidenceText, `concerns[${index}]`)
    );
    proposal.mustHave.forEach((constraint, index) =>
        assertEvidenceExists(
            userMessage,
            constraint.evidenceText,
            `mustHave[${index}]`
        )
    );
    proposal.preferences.forEach((preference, index) =>
        assertEvidenceExists(
            userMessage,
            preference.evidenceText,
            `preferences[${index}]`
        )
    );
    if (proposal.importanceRelation) {
        assertEvidenceExists(
            userMessage,
            proposal.importanceRelation.evidenceText,
            "importanceRelation"
        );
    }
    if (proposal.longTermPreferenceAction) {
        assertEvidenceExists(
            userMessage,
            proposal.longTermPreferenceAction.evidenceText,
            "longTermPreferenceAction"
        );
        const allowed = new Set(
            (options.allowedLongTermPreferences ?? []).map(normalizedText)
        );
        if (!allowed.has(normalizedText(proposal.longTermPreferenceAction.value))) {
            throw new ProfileExtractionValidationError(
                "long-term preference must already exist and be confirmed"
            );
        }
    }

    const normalized = normalizeWeights(
        proposal,
        options.requireImportanceRelation === true
    );
    const importanceResolution =
        (proposal.importanceResolution === "ranked" ||
            proposal.importanceResolution === "equal") &&
        normalized.rankingMode === "comparison_only"
            ? "unresolved"
            : proposal.importanceResolution;

    return {
        ...proposal,
        importanceResolution,
        ...normalized,
    };
}
