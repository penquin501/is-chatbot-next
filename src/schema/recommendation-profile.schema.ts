// Canonical recommendation-profile contract. All other profile types re-export
// this file so the existing production flow and the final WP1A fields cannot
// drift into separate schemas.

export const ALLOWED_BODY_TYPES = [
    "sedan",
    "hatchback",
    "mpv-suv",
    "pickup-truck",
] as const;

export type BodyType = (typeof ALLOWED_BODY_TYPES)[number];

export const ALLOWED_TRANSMISSIONS = ["auto", "manual"] as const;

export type Transmission = (typeof ALLOWED_TRANSMISSIONS)[number];

export type ProfileSourceStatus =
    | "explicit"
    | "inferred"
    | "confirmed"
    | "rejected"
    | "skipped";

export type InformationStatus =
    | "sufficient"
    | "partial"
    | "needs_verification";

export type RankingMode =
    | "personalized"
    | "equal_weight"
    | "comparison_only";

export type RecommendationCycleStatus =
    | "idle"
    | "collecting"
    | "ready"
    | "recommended"
    | "completed"
    | "restart_pending"
    | "closed";

export type QuestionStatus = "not_asked" | "asked" | "answered" | "skipped";

export type PendingNumericClarification = {
    rawValue: string;
    numericValue: number;
    candidateFields: Array<"budgetMax" | "maxMileage">;
    evidenceText: string;
    askedAt: string;
};

export type PendingImportanceClarification = {
    factors: string[];
    evidenceText: string;
    sourceMessageId: string;
    askedAt: string;
};

export type TemporaryRecommendationScenario = {
    scenarioId: string;
    status: "active";
    baseCriteria: LegacyRecommendationCriteria;
    criteria: LegacyRecommendationCriteria;
    changedFields: Array<keyof LegacyRecommendationCriteria>;
    sourceMessageIds: string[];
    createdAt: string;
    updatedAt: string;
};

export type WishlistObservedRanges = {
    price: { min: number; max: number } | null;
    year: { min: number; max: number } | null;
    mileageKm: { min: number; max: number } | null;
};

export type WishlistProfileProposal = {
    proposalId: string;
    status: "pending";
    sourceVehicleIds: string[];
    baseCriteria: LegacyRecommendationCriteria;
    proposedCriteria: LegacyRecommendationCriteria;
    changedFields: Array<keyof LegacyRecommendationCriteria>;
    softPreferenceFields: Array<keyof LegacyRecommendationCriteria>;
    unresolvedFields: Array<
        "preferredBrands" | "preferredBodyTypes" | "transmission"
    >;
    observedRanges: WishlistObservedRanges;
    createdAt: string;
};

export type WishlistPersonalizationEvent = {
    proposalId: string;
    action: "proposed" | "confirmed" | "rejected" | "skipped";
    sourceVehicleIds: string[];
    changedFields: Array<keyof LegacyRecommendationCriteria>;
    occurredAt: string;
};

export type EvidenceRef = {
    messageId: string;
    text: string;
};

export type ProfileFact<T = string> = {
    value: T;
    status: ProfileSourceStatus;
    evidence: EvidenceRef[];
    reason: string | null;
};

export type CommunicationPreferences = {
    understoodTopics: string[];
    needsExplanation: string[];
    preferredStyle: string | null;
    evidenceMessageIds: string[];
};

export type LongTermRecommendationProfile = {
    usagePatterns: ProfileFact[];
    confirmedPreferences: ProfileFact[];
    communicationPreferences: CommunicationPreferences;
};

export type BudgetPreference = {
    target: number | null;
    maximum: number | null;
    currency: "THB";
    status: ProfileSourceStatus | null;
    evidenceMessageIds: string[];
};

export type MustHaveConstraint = {
    factor: string;
    expectedValue: unknown;
    status: Exclude<ProfileSourceStatus, "inferred" | "skipped">;
    evidence: EvidenceRef[];
    reason: string | null;
};

export type PreferenceWeight = {
    factor: string;
    weight: number | null;
    status: ProfileSourceStatus;
    evidenceMessageIds: string[];
    reason: string | null;
    model: string | null;
    promptVersion: string | null;
    calculatedAt: string | null;
};

export type AppearanceFeedback = {
    vehicleId: string;
    sentiment: "liked" | "disliked";
    reason: string | null;
    status: ProfileSourceStatus;
    evidenceMessageIds: string[];
};

export type ProfileRevision = {
    operation: "add" | "update" | "remove" | "reject";
    field: string;
    previousValue: unknown;
    value: unknown;
    status: ProfileSourceStatus;
    evidence: EvidenceRef;
    reason: string;
    model: string;
    promptVersion: string;
    occurredAt: string;
};

export type ConversationGuardEvent = {
    guardCode: string;
    policyVersion: string;
    action: "allowed" | "refused" | "fallback" | "referred";
    occurredAt: string;
};

export type CandidateConstraintDecision = {
    factor: string;
    status: "pass" | "fail" | "unknown";
    expectedValue: unknown;
    actualValue: unknown;
    reason: string;
};

export type CandidateFactSnapshot = {
    carId: string;
    saleStatusId?: number | null;
    saleStatusName?: string | null;
    title: string | null;
    price: number | null;
    year: number | null;
    mileageKm: number | null;
    bodyType: string | null;
    brand: string | null;
    model: string | null;
    fuel: string | null;
    transmission: string | null;
    features: string[];
    highlights: string[];
};

export type CandidateFilterResult = {
    vehicleId: string;
    status: "eligible" | "excluded" | "needs_verification";
    facts: CandidateFactSnapshot;
    decisions: CandidateConstraintDecision[];
};

export type RankingWeight = {
    factor: string;
    weight: number;
    status: ProfileSourceStatus;
    evidenceMessageIds: string[];
    reason: string;
};

export type RankingModelMetadata = {
    provider: string;
    model: string;
    promptVersion: string;
};

export type RankingWeightSnapshot = {
    mode: RankingMode;
    weights: RankingWeight[];
    unsupportedFactors: string[];
    fallbackReason: string | null;
    modelMetadata: RankingModelMetadata;
};

export type CandidateFactorScore = {
    factor: string;
    status: "scored" | "missing" | "unsupported";
    actualValue: unknown;
    normalizedScore: number | null;
    appliedWeight: number | null;
    reason: string;
};

export type CandidateRankingResult = {
    vehicleId: string;
    rank: number | null;
    previousRank: number | null;
    totalScore: number | null;
    rankingStatus: "ranked" | "needs_verification";
    factorScores: CandidateFactorScore[];
    missingFactors: string[];
};

export type RankingSnapshot = {
    rankingRevision: number;
    rankedAt: string;
    scoringRuleVersion: string;
    weightSnapshot: RankingWeightSnapshot;
    candidateScores: CandidateRankingResult[];
};

export type CarSearchSnapshot = {
    searchId: string;
    cycleId: string;
    scenarioId?: string | null;
    searchedAt: string;
    filteringRuleVersion: string;
    requestBody: Record<string, unknown>;
    rawCandidateCount: number;
    candidates: CandidateFilterResult[];
    rankings: RankingSnapshot[];
};

export type ActiveRecommendationCycle = {
    cycleId: string | null;
    status: RecommendationCycleStatus;
    startedAt: string | null;
    updatedAt: string | null;
    statusBeforeRestart: Exclude<RecommendationCycleStatus, "restart_pending" | "closed"> | null;
    restartRequestedAt: string | null;
    restartRequestMessageId: string | null;
    pendingRestartCriteria: PendingRestartCriteria | null;
    usageContext: ProfileFact[];
    budget: BudgetPreference;
    mustHave: MustHaveConstraint[];
    concerns: ProfileFact[];
    preferences: PreferenceWeight[];
    appearanceFeedback: AppearanceFeedback[];
    revisions: ProfileRevision[];
    guardEvents: ConversationGuardEvent[];
    searchSnapshots: CarSearchSnapshot[];
    questionState: Record<string, QuestionStatus>;
    pendingNumericClarification: PendingNumericClarification | null;
    pendingImportanceClarification: PendingImportanceClarification | null;
    pendingLongTermPreference: string | null;
    temporaryScenario: TemporaryRecommendationScenario | null;
    pendingWishlistProposal: WishlistProfileProposal | null;
    pendingBookingRequest: PendingBookingRequest | null;
    advisorRouting: AdvisorRoutingState;
    wishlistSoftPreferenceFields: Array<keyof LegacyRecommendationCriteria>;
    rankingMode: RankingMode;
    informationStatus: InformationStatus;
};

export type AdvisorSpecialist =
    | "mechanic"
    | "valuation"
    | "document_risk"
    | "usage";

export type AdvisorMode = "single" | "full_multi" | "conditional_multi";

export type AdvisorOfferStatus =
    | "not_offered"
    | "offered"
    | "accepted"
    | "declined"
    | "skipped";

export type AdvisorRoutingState = {
    offerStatus: AdvisorOfferStatus;
    offeredSpecialists: AdvisorSpecialist[];
    offeredAt: string | null;
    offerMessageId: string | null;
    resolvedAt: string | null;
};

export type AdvisorFinding = {
    vehicleId: string;
    vehicleLabel?: string;
    advisorRank?: number | null;
    observation: string;
    evidenceFields: string[];
    kind: "fact" | "analysis" | "needs_verification";
    tradeoff?: string | null;
    nextStep?: string;
};

export type AdvisorSpecialistAnalysis = {
    overview: string;
    vehicleFindings: AdvisorFinding[];
    missingData: string[];
    followUpSuggestion: string | null;
};

export type AdvisorSpecialistReport = {
    specialist: AdvisorSpecialist;
    status: "completed" | "failed" | "insufficient_data";
    analysis: AdvisorSpecialistAnalysis | null;
    latencyMs: number;
    promptVersion: string;
    errorCode: string | null;
    publicMessage: string | null;
    completedAt: string;
};

export type AdvisorReportSynthesis = {
    introduction: string;
    sections: Array<{
        specialist: AdvisorSpecialist;
        title: string;
        summary?: string;
        content: string;
    }>;
    disagreements: string[];
    missingData: string[];
    conclusion: string;
    usedFallback: boolean;
};

export type AdvisorReport = {
    reportId: string;
    searchId: string;
    cycleId: string;
    mode: AdvisorMode;
    question: string | null;
    candidateVehicleIds: string[];
    results: AdvisorSpecialistReport[];
    synthesis: AdvisorReportSynthesis;
    /** New reports start with one general Top-5 overview; specialist results are added on demand. */
    overviewGenerated?: boolean;
    metrics: {
        modelCalls?: number;
        specialistCalls: number;
        totalLatencyMs: number;
        completed: number;
        insufficientData: number;
        failed: number;
    };
    status: "completed" | "partial" | "failed";
    createdAt: string;
    updatedAt: string;
};

export type RecommendationCycleArchive = {
    cycle: ActiveRecommendationCycle;
    requirementSnapshot: LegacyRecommendationCriteria;
    closedAt: string;
    closeReason: string | null;
};

export type SessionWishlistItem = {
    vehicleId: string;
    searchId: string;
    facts: CandidateFactSnapshot;
    selectedAt: string;
};

export type InterestEvent = {
    vehicleId: string;
    searchId: string;
    action: "selected" | "removed";
    occurredAt: string;
};

export type SessionBookingItem = {
    vehicleId: string;
    searchId: string;
    cycleId: string;
    facts: CandidateFactSnapshot;
    previousSaleStatusId?: 1 | 2 | 3 | null;
    status: "booked" | "cancelled";
    bookedAt: string;
    cancelledAt: string | null;
};

export type BookingEvent = {
    vehicleId: string;
    searchId: string;
    cycleId: string;
    action: "booked" | "cancelled";
    occurredAt: string;
};

export type PendingBookingRequest = {
    vehicleId: string | null;
    searchId: string;
    cycleId: string;
    requestedAt: string;
};

/**
 * Legacy search criteria remain at the top level during the in-place WP1A
 * migration because existing production modules consume these exact fields.
 * They are compatibility fields, not a second profile contract.
 */
export type LegacyRecommendationCriteria = {
    budgetMin: number | null;
    budgetMax: number | null;
    preferredBrands: string[];
    avoidBrands: string[];
    preferredBodyTypes: string[];
    yearMin: number | null;
    yearMax: number | null;
    transmission: Transmission | null;
    maxMileage: number | null;
};

export type PendingRestartFact = {
    value: string;
    source: "explicit" | "inferred";
    evidenceText: string;
    reason: string;
};

export type PendingRestartMustHave = {
    factor: string;
    expectedValue: unknown;
    evidenceText: string;
    reason: string;
};

export type PendingRestartPreference = {
    factor: string;
    weight: number | null;
    source: "explicit" | "inferred";
    evidenceText: string;
    reason: string;
};

/**
 * Criteria extracted from the reset message, held until the user confirms
 * that the old recommendation cycle should be replaced.
 */
export type PendingRestartCriteria = {
    sourceMessageId: string;
    capturedAt: string;
    legacyCriteria: LegacyRecommendationCriteria;
    usageContext: PendingRestartFact[];
    concerns: PendingRestartFact[];
    mustHave: PendingRestartMustHave[];
    preferences: PendingRestartPreference[];
    importanceResolution: "ranked" | "equal" | "unresolved" | "not_applicable";
    rankingMode: RankingMode;
    model: string;
    promptVersion: string;
};

export type RecommendationProfileScopes = {
    longTermProfile: LongTermRecommendationProfile;
    activeCycle: ActiveRecommendationCycle;
    cycleHistory: RecommendationCycleArchive[];
    wishlist: SessionWishlistItem[];
    interestEvents: InterestEvent[];
    wishlistPersonalizationEvents: WishlistPersonalizationEvent[];
    bookings: SessionBookingItem[];
    bookingEvents: BookingEvent[];
    advisorReports: AdvisorReport[];
};

/**
 * Nested WP1A scopes are optional only at legacy call sites during the in-place
 * migration. Defaults and the compatibility adapter always return the complete
 * form below, so new code never has to manufacture missing scopes.
 */
export type RecommendationProfile = LegacyRecommendationCriteria &
    Partial<RecommendationProfileScopes>;

export type CompleteRecommendationProfile = LegacyRecommendationCriteria &
    RecommendationProfileScopes;

function createDefaultLongTermProfile(): LongTermRecommendationProfile {
    return {
        usagePatterns: [],
        confirmedPreferences: [],
        communicationPreferences: {
            understoodTopics: [],
            needsExplanation: [],
            preferredStyle: null,
            evidenceMessageIds: [],
        },
    };
}

function createDefaultActiveCycle(): ActiveRecommendationCycle {
    return {
        cycleId: null,
        status: "idle",
        startedAt: null,
        updatedAt: null,
        statusBeforeRestart: null,
        restartRequestedAt: null,
        restartRequestMessageId: null,
        pendingRestartCriteria: null,
        usageContext: [],
        budget: {
            target: null,
            maximum: null,
            currency: "THB",
            status: null,
            evidenceMessageIds: [],
        },
        mustHave: [],
        concerns: [],
        preferences: [],
        appearanceFeedback: [],
        revisions: [],
        guardEvents: [],
        searchSnapshots: [],
        questionState: {},
        pendingNumericClarification: null,
        pendingImportanceClarification: null,
        pendingLongTermPreference: null,
        temporaryScenario: null,
        pendingWishlistProposal: null,
        pendingBookingRequest: null,
        advisorRouting: {
            offerStatus: "not_offered",
            offeredSpecialists: [],
            offeredAt: null,
            offerMessageId: null,
            resolvedAt: null,
        },
        wishlistSoftPreferenceFields: [],
        rankingMode: "comparison_only",
        informationStatus: "partial",
    };
}

export function createDefaultRecommendationProfile(): CompleteRecommendationProfile {
    return {
        budgetMin: null,
        budgetMax: null,
        preferredBrands: [],
        avoidBrands: [],
        preferredBodyTypes: [],
        yearMin: null,
        yearMax: null,
        transmission: null,
        maxMileage: null,
        longTermProfile: createDefaultLongTermProfile(),
        activeCycle: createDefaultActiveCycle(),
        cycleHistory: [],
        wishlist: [],
        interestEvents: [],
        wishlistPersonalizationEvents: [],
        bookings: [],
        bookingEvents: [],
        advisorReports: [],
    };
}

export const DEFAULT_RECOMMENDATION_PROFILE: CompleteRecommendationProfile =
    createDefaultRecommendationProfile();

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nullableNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringArray(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
}

function transmission(value: unknown): Transmission | null {
    return value === "auto" || value === "manual" ? value : null;
}

function adaptAdvisorReports(value: unknown): AdvisorReport[] {
    if (!Array.isArray(value)) return [];
    return value
        .filter(
            (item): item is Record<string, unknown> =>
                isRecord(item) &&
                typeof item.reportId === "string" &&
                typeof item.searchId === "string"
        )
        .map((item) => {
            const report = item as unknown as AdvisorReport;
            const results = Array.isArray(item.results)
                ? (item.results as AdvisorSpecialistReport[])
                : [];
            const metrics = isRecord(item.metrics)
                ? item.metrics
                : {};
            return {
                ...report,
                results,
                metrics: {
                    modelCalls:
                        typeof metrics.modelCalls === "number"
                            ? metrics.modelCalls
                            : undefined,
                    specialistCalls:
                        typeof metrics.specialistCalls === "number"
                            ? metrics.specialistCalls
                            : results.length,
                    totalLatencyMs:
                        typeof metrics.totalLatencyMs === "number"
                            ? metrics.totalLatencyMs
                            : 0,
                    completed:
                        typeof metrics.completed === "number"
                            ? metrics.completed
                            : results.filter(
                                  (result) => result.status === "completed"
                              ).length,
                    insufficientData:
                        typeof metrics.insufficientData === "number"
                            ? metrics.insufficientData
                            : results.filter(
                                  (result) =>
                                      result.status === "insufficient_data"
                              ).length,
                    failed:
                        typeof metrics.failed === "number"
                            ? metrics.failed
                            : results.filter(
                                  (result) => result.status === "failed"
                              ).length,
                },
            };
        });
}

function adaptLongTermProfile(value: unknown): LongTermRecommendationProfile {
    if (!isRecord(value)) return createDefaultLongTermProfile();

    const communication = isRecord(value.communicationPreferences)
        ? value.communicationPreferences
        : {};

    return {
        usagePatterns: Array.isArray(value.usagePatterns)
            ? (value.usagePatterns as ProfileFact[])
            : [],
        confirmedPreferences: Array.isArray(value.confirmedPreferences)
            ? (value.confirmedPreferences as ProfileFact[])
            : [],
        communicationPreferences: {
            understoodTopics: stringArray(communication.understoodTopics),
            needsExplanation: stringArray(communication.needsExplanation),
            preferredStyle:
                typeof communication.preferredStyle === "string"
                    ? communication.preferredStyle
                    : null,
            evidenceMessageIds: stringArray(communication.evidenceMessageIds),
        },
    };
}

function adaptActiveCycle(value: unknown): ActiveRecommendationCycle {
    const defaults = createDefaultActiveCycle();
    if (!isRecord(value)) return defaults;

    const budget = isRecord(value.budget) ? value.budget : {};

    return {
        ...defaults,
        cycleId: typeof value.cycleId === "string" ? value.cycleId : null,
        status:
            typeof value.status === "string"
                ? (value.status as RecommendationCycleStatus)
                : defaults.status,
        startedAt: typeof value.startedAt === "string" ? value.startedAt : null,
        updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : null,
        statusBeforeRestart:
            typeof value.statusBeforeRestart === "string"
                ? (value.statusBeforeRestart as ActiveRecommendationCycle["statusBeforeRestart"])
                : null,
        restartRequestedAt:
            typeof value.restartRequestedAt === "string"
                ? value.restartRequestedAt
                : null,
        restartRequestMessageId:
            typeof value.restartRequestMessageId === "string"
                ? value.restartRequestMessageId
                : null,
        pendingRestartCriteria:
            isRecord(value.pendingRestartCriteria) &&
            typeof value.pendingRestartCriteria.sourceMessageId === "string" &&
            typeof value.pendingRestartCriteria.capturedAt === "string" &&
            isRecord(value.pendingRestartCriteria.legacyCriteria) &&
            Array.isArray(value.pendingRestartCriteria.usageContext) &&
            Array.isArray(value.pendingRestartCriteria.concerns) &&
            Array.isArray(value.pendingRestartCriteria.mustHave) &&
            Array.isArray(value.pendingRestartCriteria.preferences) &&
            typeof value.pendingRestartCriteria.importanceResolution === "string" &&
            typeof value.pendingRestartCriteria.rankingMode === "string" &&
            typeof value.pendingRestartCriteria.model === "string" &&
            typeof value.pendingRestartCriteria.promptVersion === "string"
                ? (value.pendingRestartCriteria as PendingRestartCriteria)
                : null,
        usageContext: Array.isArray(value.usageContext)
            ? (value.usageContext as ProfileFact[])
            : [],
        budget: {
            ...defaults.budget,
            target: nullableNumber(budget.target),
            maximum: nullableNumber(budget.maximum),
            status:
                typeof budget.status === "string"
                    ? (budget.status as ProfileSourceStatus)
                    : null,
            evidenceMessageIds: stringArray(budget.evidenceMessageIds),
        },
        mustHave: Array.isArray(value.mustHave)
            ? (value.mustHave as MustHaveConstraint[])
            : [],
        concerns: Array.isArray(value.concerns)
            ? (value.concerns as ProfileFact[])
            : [],
        preferences: Array.isArray(value.preferences)
            ? (value.preferences as PreferenceWeight[])
            : [],
        appearanceFeedback: Array.isArray(value.appearanceFeedback)
            ? (value.appearanceFeedback as AppearanceFeedback[])
            : [],
        revisions: Array.isArray(value.revisions)
            ? (value.revisions as ProfileRevision[])
            : [],
        guardEvents: Array.isArray(value.guardEvents)
            ? (value.guardEvents as ConversationGuardEvent[])
            : [],
        searchSnapshots: Array.isArray(value.searchSnapshots)
            ? (value.searchSnapshots as CarSearchSnapshot[]).map((snapshot) => ({
                  ...snapshot,
                  rankings: Array.isArray(snapshot.rankings)
                      ? snapshot.rankings
                      : [],
              }))
            : [],
        questionState: isRecord(value.questionState)
            ? (value.questionState as Record<string, QuestionStatus>)
            : {},
        pendingNumericClarification:
            isRecord(value.pendingNumericClarification) &&
            typeof value.pendingNumericClarification.rawValue === "string" &&
            typeof value.pendingNumericClarification.numericValue === "number" &&
            Array.isArray(value.pendingNumericClarification.candidateFields) &&
            typeof value.pendingNumericClarification.evidenceText === "string" &&
            typeof value.pendingNumericClarification.askedAt === "string"
                ? (value.pendingNumericClarification as PendingNumericClarification)
                : null,
        pendingImportanceClarification:
            isRecord(value.pendingImportanceClarification) &&
            Array.isArray(value.pendingImportanceClarification.factors) &&
            value.pendingImportanceClarification.factors.every(
                (factor) => typeof factor === "string"
            ) &&
            typeof value.pendingImportanceClarification.evidenceText ===
                "string" &&
            typeof value.pendingImportanceClarification.sourceMessageId ===
                "string" &&
            typeof value.pendingImportanceClarification.askedAt === "string"
                ? (value.pendingImportanceClarification as PendingImportanceClarification)
                : null,
        pendingLongTermPreference:
            typeof value.pendingLongTermPreference === "string"
                ? value.pendingLongTermPreference
                : null,
        temporaryScenario:
            isRecord(value.temporaryScenario) &&
            typeof value.temporaryScenario.scenarioId === "string" &&
            value.temporaryScenario.status === "active" &&
            isRecord(value.temporaryScenario.baseCriteria) &&
            isRecord(value.temporaryScenario.criteria) &&
            Array.isArray(value.temporaryScenario.changedFields) &&
            Array.isArray(value.temporaryScenario.sourceMessageIds) &&
            typeof value.temporaryScenario.createdAt === "string" &&
            typeof value.temporaryScenario.updatedAt === "string"
                ? (value.temporaryScenario as TemporaryRecommendationScenario)
                : null,
        pendingWishlistProposal:
            isRecord(value.pendingWishlistProposal) &&
            typeof value.pendingWishlistProposal.proposalId === "string" &&
            value.pendingWishlistProposal.status === "pending" &&
            Array.isArray(value.pendingWishlistProposal.sourceVehicleIds) &&
            isRecord(value.pendingWishlistProposal.baseCriteria) &&
            isRecord(value.pendingWishlistProposal.proposedCriteria) &&
            Array.isArray(value.pendingWishlistProposal.changedFields) &&
            (value.pendingWishlistProposal.softPreferenceFields === undefined ||
                Array.isArray(
                    value.pendingWishlistProposal.softPreferenceFields
                )) &&
            Array.isArray(value.pendingWishlistProposal.unresolvedFields) &&
            isRecord(value.pendingWishlistProposal.observedRanges) &&
            typeof value.pendingWishlistProposal.createdAt === "string"
                ? (value.pendingWishlistProposal as WishlistProfileProposal)
                : null,
        pendingBookingRequest:
            isRecord(value.pendingBookingRequest) &&
            (value.pendingBookingRequest.vehicleId === null ||
                typeof value.pendingBookingRequest.vehicleId === "string") &&
            typeof value.pendingBookingRequest.searchId === "string" &&
            typeof value.pendingBookingRequest.cycleId === "string" &&
            typeof value.pendingBookingRequest.requestedAt === "string"
                ? (value.pendingBookingRequest as PendingBookingRequest)
                : null,
        advisorRouting:
            isRecord(value.advisorRouting) &&
            [
                "not_offered",
                "offered",
                "accepted",
                "declined",
                "skipped",
            ].includes(String(value.advisorRouting.offerStatus))
                ? {
                      offerStatus: value.advisorRouting
                          .offerStatus as AdvisorOfferStatus,
                      offeredSpecialists: Array.isArray(
                          value.advisorRouting.offeredSpecialists
                      )
                          ? (
                                value.advisorRouting
                                    .offeredSpecialists as unknown[]
                            ).filter(
                                (item): item is AdvisorSpecialist =>
                                    item === "mechanic" ||
                                    item === "valuation" ||
                                    item === "document_risk" ||
                                    item === "usage"
                            )
                          : [],
                      offeredAt:
                          typeof value.advisorRouting.offeredAt === "string"
                              ? value.advisorRouting.offeredAt
                              : null,
                      offerMessageId:
                          typeof value.advisorRouting.offerMessageId ===
                          "string"
                              ? value.advisorRouting.offerMessageId
                              : null,
                      resolvedAt:
                          typeof value.advisorRouting.resolvedAt === "string"
                              ? value.advisorRouting.resolvedAt
                              : null,
                  }
                : defaults.advisorRouting,
        wishlistSoftPreferenceFields: Array.isArray(
            value.wishlistSoftPreferenceFields
        )
            ? (value.wishlistSoftPreferenceFields as Array<
                  keyof LegacyRecommendationCriteria
              >)
            : [],
        rankingMode:
            typeof value.rankingMode === "string"
                ? (value.rankingMode as RankingMode)
                : defaults.rankingMode,
        informationStatus:
            typeof value.informationStatus === "string"
                ? (value.informationStatus as InformationStatus)
                : defaults.informationStatus,
    };
}

/**
 * Reads both the old flat JSONB shape and the final WP1A shape. This function
 * does not persist or mutate data; database migration is a separate topic.
 */
export function adaptRecommendationProfile(
    value: unknown
): CompleteRecommendationProfile {
    const source = isRecord(value) ? value : {};

    return {
        budgetMin: nullableNumber(source.budgetMin),
        budgetMax: nullableNumber(source.budgetMax),
        preferredBrands: stringArray(source.preferredBrands),
        avoidBrands: stringArray(source.avoidBrands),
        preferredBodyTypes: stringArray(source.preferredBodyTypes),
        yearMin: nullableNumber(source.yearMin),
        yearMax: nullableNumber(source.yearMax),
        transmission: transmission(source.transmission),
        maxMileage: nullableNumber(source.maxMileage),
        longTermProfile: adaptLongTermProfile(source.longTermProfile),
        activeCycle: adaptActiveCycle(source.activeCycle),
        cycleHistory: Array.isArray(source.cycleHistory)
            ? (source.cycleHistory as RecommendationCycleArchive[])
            : [],
        wishlist: Array.isArray(source.wishlist)
            ? (source.wishlist as SessionWishlistItem[])
            : [],
        interestEvents: Array.isArray(source.interestEvents)
            ? (source.interestEvents as InterestEvent[])
            : [],
        wishlistPersonalizationEvents: Array.isArray(
            source.wishlistPersonalizationEvents
        )
            ? (source.wishlistPersonalizationEvents as WishlistPersonalizationEvent[])
            : [],
        bookings: Array.isArray(source.bookings)
            ? (source.bookings as SessionBookingItem[])
            : [],
        bookingEvents: Array.isArray(source.bookingEvents)
            ? (source.bookingEvents as BookingEvent[])
            : [],
        advisorReports: adaptAdvisorReports(source.advisorReports),
    };
}
