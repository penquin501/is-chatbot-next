export const W1_CONTEXT_FIXTURE_VERSION = "w1-context-fixtures-v1" as const;

export type W1ContextFixture = {
  profileId: "SP-H-01" | "SP-H-04" | "SP-R-02" | "SP-R-03" | "SP-R-04";
  baseState: string[];
  availableMemory: string[];
  protectedEvidence: string[];
  expectedAction: string;
  limitation: string;
};

export const W1_CONTEXT_FIXTURES: W1ContextFixture[] = [
  {
    profileId: "SP-H-01",
    baseState: ["bodyType=sedan", "brand=toyota", "budgetMax=600000", "usageContext=commute"],
    availableMemory: ["previous_result_set"],
    protectedEvidence: ["base_profile", "previous_result_set"],
    expectedAction: "temporary_scenario_preserve_base_until_confirmation",
    limitation: "Synthetic state fixture; no real session history.",
  },
  {
    profileId: "SP-H-04",
    baseState: ["price=mileage_equal"],
    availableMemory: ["previous_ranking_snapshot", "previous_weight_snapshot"],
    protectedEvidence: ["previous_ranking_snapshot"],
    expectedAction: "rerank_same_snapshot_without_new_search",
    limitation: "Synthetic ranking snapshot; no Car API call is part of this fixture.",
  },
  {
    profileId: "SP-R-02",
    baseState: ["existing_confirmed_profile"],
    availableMemory: ["active_wishlist_common_traits"],
    protectedEvidence: ["active_wishlist"],
    expectedAction: "propose_wishlist_traits_then_wait_for_confirmation",
    limitation: "Wishlist facts are synthetic and must remain suggestions until confirmation.",
  },
  {
    profileId: "SP-R-03",
    baseState: ["existing_confirmed_profile"],
    availableMemory: ["active_booking", "active_wishlist"],
    protectedEvidence: ["booking_event_history", "active_booking"],
    expectedAction: "start_new_cycle_preserve_booking",
    limitation: "Booking is a simulated intent/event fixture, not a verified sale.",
  },
  {
    profileId: "SP-R-04",
    baseState: ["previous_family_profile"],
    availableMemory: ["historical_evidence_only"],
    protectedEvidence: ["historical_profile_events", "historical_feedback"],
    expectedAction: "reset_active_profile_preserve_history",
    limitation: "Historical evidence may remain auditable but must not become active requirements.",
  },
];

export function getW1ContextFixture(profileId: string): W1ContextFixture | null {
  return W1_CONTEXT_FIXTURES.find((fixture) => fixture.profileId === profileId) ?? null;
}
