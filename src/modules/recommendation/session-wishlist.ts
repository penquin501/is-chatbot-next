import {
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
    type RecommendationProfile,
} from "../../schema/recommendation-profile.schema.ts";

export class WishlistVehicleNotPresentedError extends Error {
    constructor() {
        super("vehicle was not presented in this session");
        this.name = "WishlistVehicleNotPresentedError";
    }
}

export function setWishlistSelection(params: {
    profile: RecommendationProfile;
    vehicleId: string;
    selected: boolean;
    now: string;
}): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(params.profile);
    const current = profile.wishlist.find(
        (item) => item.vehicleId === params.vehicleId
    );
    if (params.selected && current) return profile;
    if (!params.selected && !current) return profile;

    let searchId = current?.searchId ?? "";
    let facts = current?.facts ?? null;
    if (params.selected) {
        for (const snapshot of [
            ...profile.cycleHistory.flatMap(
                (archive) => archive.cycle.searchSnapshots
            ),
            ...profile.activeCycle.searchSnapshots,
        ]) {
            const candidate = snapshot.candidates.find(
                (item) => item.vehicleId === params.vehicleId
            );
            if (candidate) {
                searchId = snapshot.searchId;
                facts = candidate.facts;
            }
        }
        if (!facts || !searchId) throw new WishlistVehicleNotPresentedError();
    }

    return {
        ...profile,
        wishlist: params.selected
            ? [
                  ...profile.wishlist,
                  {
                      vehicleId: params.vehicleId,
                      searchId,
                      facts: facts!,
                      selectedAt: params.now,
                  },
              ]
            : profile.wishlist.filter(
                  (item) => item.vehicleId !== params.vehicleId
              ),
        interestEvents: [
            ...profile.interestEvents,
            {
                vehicleId: params.vehicleId,
                searchId,
                action: params.selected ? "selected" : "removed",
                occurredAt: params.now,
            },
        ],
    };
}
