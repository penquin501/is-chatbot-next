// Compatibility import path for UI and legacy production modules.
// The canonical contract lives in src/schema/recommendation-profile.schema.ts.
export type {
    ActiveRecommendationCycle,
    AdvisorMode,
    AdvisorOfferStatus,
    AdvisorRoutingState,
    AdvisorSpecialist,
    AppearanceFeedback,
    BodyType,
    BudgetPreference,
    CommunicationPreferences,
    CompleteRecommendationProfile,
    EvidenceRef,
    InformationStatus,
    LegacyRecommendationCriteria,
    LongTermRecommendationProfile,
    MustHaveConstraint,
    PreferenceWeight,
    ProfileFact,
    ProfileSourceStatus,
    QuestionStatus,
    RankingMode,
    RecommendationCycleStatus,
    RecommendationProfile,
    RecommendationProfileScopes,
    Transmission,
    TemporaryRecommendationScenario,
} from "@/schema/recommendation-profile.schema";

export {
    ALLOWED_BODY_TYPES,
    ALLOWED_TRANSMISSIONS,
    DEFAULT_RECOMMENDATION_PROFILE,
    adaptRecommendationProfile,
    createDefaultRecommendationProfile,
} from "@/schema/recommendation-profile.schema";
