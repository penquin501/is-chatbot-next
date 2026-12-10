import {
    ALLOWED_BODY_TYPES,
    ALLOWED_TRANSMISSIONS,
    adaptRecommendationProfile,
    type CompleteRecommendationProfile,
    type LegacyRecommendationCriteria,
    type RecommendationProfile,
    type SessionWishlistItem,
    type WishlistObservedRanges,
    type WishlistProfileProposal,
} from "../../schema/recommendation-profile.schema.ts";

type MajorityField =
    | "preferredBrands"
    | "preferredBodyTypes"
    | "transmission";

export type WishlistAnalysis = {
    proposal: WishlistProfileProposal | null;
    unresolvedFields: MajorityField[];
};

function clean(value: string | null): string | null {
    const normalized = value?.trim().toLowerCase() ?? "";
    return normalized || null;
}

function strictMajority(
    values: Array<string | null>,
    totalItems: number
): string | null {
    const counts = new Map<string, number>();
    for (const value of values) {
        const normalized = clean(value);
        if (!normalized) continue;
        counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    }

    const winner = [...counts.entries()]
        .sort(([aValue, aCount], [bValue, bCount]) =>
            bCount - aCount || aValue.localeCompare(bValue)
        )[0];
    return winner && winner[1] > totalItems / 2 ? winner[0] : null;
}

function numericRange(
    values: Array<number | null>,
    minimumEvidence = 1
): { min: number; max: number } | null {
    const available = values.filter(
        (value): value is number =>
            typeof value === "number" && Number.isFinite(value)
    );
    return available.length >= minimumEvidence
        ? { min: Math.min(...available), max: Math.max(...available) }
        : null;
}

function criteriaFrom(profile: RecommendationProfile): LegacyRecommendationCriteria {
    const current = adaptRecommendationProfile(profile);
    return {
        budgetMin: current.budgetMin,
        budgetMax: current.budgetMax,
        preferredBrands: [...current.preferredBrands],
        avoidBrands: [...current.avoidBrands],
        preferredBodyTypes: [...current.preferredBodyTypes],
        yearMin: current.yearMin,
        yearMax: current.yearMax,
        transmission: current.transmission,
        maxMileage: current.maxMileage,
    };
}

function changedCriteriaFields(
    base: LegacyRecommendationCriteria,
    proposed: LegacyRecommendationCriteria
): Array<keyof LegacyRecommendationCriteria> {
    return (Object.keys(base) as Array<keyof LegacyRecommendationCriteria>)
        .filter((field) =>
            JSON.stringify(base[field]) !== JSON.stringify(proposed[field])
        );
}

export function analyzeWishlistForProfile(params: {
    profile: RecommendationProfile;
    items?: SessionWishlistItem[];
    proposalId: string;
    now: string;
}): WishlistAnalysis {
    const profile = adaptRecommendationProfile(params.profile);
    const items = params.items ?? profile.wishlist;
    const totalItems = items.length;
    if (totalItems === 0) {
        return { proposal: null, unresolvedFields: [] };
    }

    const majorityBrand = strictMajority(
        items.map((item) => item.facts.brand),
        totalItems
    );
    const majorityBodyType = strictMajority(
        items.map((item) => item.facts.bodyType),
        totalItems
    );
    const majorityTransmission = strictMajority(
        items.map((item) => item.facts.transmission),
        totalItems
    );
    const unresolvedFields: MajorityField[] = [];
    if (!majorityBrand) unresolvedFields.push("preferredBrands");
    if (!majorityBodyType) unresolvedFields.push("preferredBodyTypes");
    if (!majorityTransmission) unresolvedFields.push("transmission");

    const observedRanges: WishlistObservedRanges = {
        price: numericRange(items.map((item) => item.facts.price)),
        year: numericRange(items.map((item) => item.facts.year), 2),
        mileageKm: numericRange(
            items.map((item) => item.facts.mileageKm),
            2
        ),
    };
    const baseCriteria = criteriaFrom(profile);
    const previousConfirmedWishlistFields =
        profile.wishlistPersonalizationEvents
            .findLast((event) => event.action === "confirmed")
            ?.changedFields.filter(
                (field) => field !== "budgetMin" && field !== "budgetMax"
            ) ?? [];
    const existingSoftFields =
        profile.activeCycle.wishlistSoftPreferenceFields.length > 0
            ? profile.activeCycle.wishlistSoftPreferenceFields
            : previousConfirmedWishlistFields;
    const proposedCriteria: LegacyRecommendationCriteria = {
        ...baseCriteria,
        // Wishlist prices describe observed interest, not a hard lower bound.
        // Keep the existing minimum so less expensive suitable cars remain.
        budgetMin: baseCriteria.budgetMin,
        budgetMax: observedRanges.price?.max ?? baseCriteria.budgetMax,
        preferredBrands: majorityBrand
            ? [majorityBrand]
            : baseCriteria.preferredBrands,
        preferredBodyTypes:
            majorityBodyType &&
            ALLOWED_BODY_TYPES.includes(
                majorityBodyType as (typeof ALLOWED_BODY_TYPES)[number]
            )
                ? [majorityBodyType]
                : baseCriteria.preferredBodyTypes,
        yearMin:
            observedRanges.year?.min ??
            (existingSoftFields.includes("yearMin")
                ? null
                : baseCriteria.yearMin),
        yearMax:
            observedRanges.year?.max ??
            (existingSoftFields.includes("yearMax")
                ? null
                : baseCriteria.yearMax),
        transmission:
            majorityTransmission &&
            ALLOWED_TRANSMISSIONS.includes(
                majorityTransmission as (typeof ALLOWED_TRANSMISSIONS)[number]
            )
                ? majorityTransmission as LegacyRecommendationCriteria["transmission"]
                : baseCriteria.transmission,
        maxMileage:
            observedRanges.mileageKm?.max ??
            (existingSoftFields.includes("maxMileage")
                ? null
                : baseCriteria.maxMileage),
    };
    const softPreferenceFields: Array<keyof LegacyRecommendationCriteria> = [
        ...(majorityBrand ? ["preferredBrands" as const] : []),
        ...(majorityBodyType ? ["preferredBodyTypes" as const] : []),
        ...(observedRanges.year
            ? (["yearMin", "yearMax"] as const)
            : []),
        ...(majorityTransmission ? ["transmission" as const] : []),
        ...(observedRanges.mileageKm ? ["maxMileage" as const] : []),
    ];
    const changedFields = [
        ...new Set([
            ...changedCriteriaFields(baseCriteria, proposedCriteria),
            ...softPreferenceFields,
            ...(observedRanges.price ? ["budgetMax" as const] : []),
        ]),
    ];

    if (changedFields.length === 0) {
        return { proposal: null, unresolvedFields };
    }

    return {
        proposal: {
            proposalId: params.proposalId,
            status: "pending",
            sourceVehicleIds: items.map((item) => item.vehicleId),
            baseCriteria,
            proposedCriteria,
            changedFields,
            softPreferenceFields,
            unresolvedFields,
            observedRanges,
            createdAt: params.now,
        },
        unresolvedFields,
    };
}

export const WISHLIST_PERSONALIZATION_MESSAGE =
    "แนะนำจากรถที่เก็บไว้";

export type WishlistProposalAnswer = "confirm" | "reject" | "skip";

export function isWishlistPersonalizationRequest(message: string): boolean {
    return message.trim() === WISHLIST_PERSONALIZATION_MESSAGE;
}

export function classifyWishlistProposalAnswer(
    message: string
): WishlistProposalAnswer {
    const normalized = message
        .trim()
        .toLocaleLowerCase("th-TH")
        .replace(/[.!?！？。]+/g, "")
        .replace(/\s+/g, " ");

    // Rejection wins when a sentence contains both an acknowledgement and a
    // refusal, for example “โอเค แต่ยังไม่ปรับ”.
    if (
        /(ไม่โอเค|ไม่ใช่|ไม่ต้อง|ไม่เอา|อย่าเพิ่ง|ยังไม่|ยกเลิก|ใช้แบบเดิม|ใช้ข้อมูลเดิม|ไม่ปรับ)/.test(
            normalized
        )
    ) {
        return "reject";
    }
    if (
        /^(ไม่)$/.test(
            normalized
        )
    ) {
        return "reject";
    }
    if (
        /^(ใช่|ยืนยัน|ตกลง|โอเค|ok|ได้เลย|ได้)(?:$|[\s,]|ครับ|ค่ะ|คะ)/.test(
            normalized
        ) ||
        /(ใช้เลย|ปรับเลย|เอาตามนี้|ยืนยันตามนี้|ปรับตามนี้|ค้นหาตามนี้|หาให้หน่อย|หาให้ดู|ลองหา|จัดมา)/.test(
            normalized
        )
    ) {
        return "confirm";
    }
    return "skip";
}

function factorsForChangedFields(
    fields: Array<keyof LegacyRecommendationCriteria>
): Set<string> {
    return new Set(
        fields.flatMap((field) => {
            if (field === "budgetMin" || field === "budgetMax")
                return ["budget", "price"];
            if (field === "yearMin" || field === "yearMax") return ["year"];
            if (field === "maxMileage") return ["mileage", "maxMileage"];
            if (field === "preferredBrands") return ["brand"];
            if (field === "avoidBrands") return ["avoidBrand"];
            if (field === "preferredBodyTypes")
                return ["bodyType", "preferredBodyTypes"];
            if (field === "transmission") return ["transmission"];
            return [];
        })
    );
}

export function createWishlistProfileProposal(params: {
    profile: RecommendationProfile;
    proposalId: string;
    now: string;
}): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(params.profile);
    const analysis = analyzeWishlistForProfile({
        profile,
        proposalId: params.proposalId,
        now: params.now,
    });
    if (!analysis.proposal) return profile;

    return {
        ...profile,
        activeCycle: {
            ...profile.activeCycle,
            updatedAt: params.now,
            pendingWishlistProposal: analysis.proposal,
        },
        wishlistPersonalizationEvents: [
            ...profile.wishlistPersonalizationEvents,
            {
                proposalId: analysis.proposal.proposalId,
                action: "proposed",
                sourceVehicleIds: analysis.proposal.sourceVehicleIds,
                changedFields: analysis.proposal.changedFields,
                occurredAt: params.now,
            },
        ],
    };
}

export function resolveWishlistProfileProposal(params: {
    profile: RecommendationProfile;
    answer: WishlistProposalAnswer;
    messageId: string;
    now: string;
    createCycleId: () => string;
}): CompleteRecommendationProfile {
    const profile = adaptRecommendationProfile(params.profile);
    const proposal = profile.activeCycle.pendingWishlistProposal;
    if (!proposal) return profile;
    const confirmed = params.answer === "confirm";
    const replacedFactors = factorsForChangedFields(proposal.changedFields);
    const wishlistSoftPreferenceFields =
        proposal.softPreferenceFields ??
        proposal.changedFields.filter(
            (field) => field !== "budgetMin" && field !== "budgetMax"
        );

    return {
        ...profile,
        ...(confirmed ? proposal.proposedCriteria : {}),
        activeCycle: {
            ...profile.activeCycle,
            cycleId:
                profile.activeCycle.cycleId ??
                (confirmed ? params.createCycleId() : null),
            status: confirmed ? "ready" : profile.activeCycle.status,
            startedAt:
                profile.activeCycle.startedAt ??
                (confirmed ? params.now : null),
            updatedAt: params.now,
            budget:
                confirmed &&
                (proposal.changedFields.includes("budgetMin") ||
                    proposal.changedFields.includes("budgetMax"))
                    ? {
                          target: proposal.proposedCriteria.budgetMin,
                          maximum: proposal.proposedCriteria.budgetMax,
                          currency: "THB",
                          status: "confirmed",
                          evidenceMessageIds: [params.messageId],
                      }
                    : profile.activeCycle.budget,
            mustHave: confirmed
                ? profile.activeCycle.mustHave.filter(
                      (constraint) =>
                          !replacedFactors.has(constraint.factor)
                  )
                : profile.activeCycle.mustHave,
            temporaryScenario: confirmed
                ? null
                : profile.activeCycle.temporaryScenario,
            pendingWishlistProposal: null,
            wishlistSoftPreferenceFields: confirmed
                ? wishlistSoftPreferenceFields
                : profile.activeCycle.wishlistSoftPreferenceFields,
        },
        wishlistPersonalizationEvents: [
            ...profile.wishlistPersonalizationEvents,
            {
                proposalId: proposal.proposalId,
                action:
                    params.answer === "confirm"
                        ? "confirmed"
                        : params.answer === "reject"
                          ? "rejected"
                          : "skipped",
                sourceVehicleIds: proposal.sourceVehicleIds,
                changedFields: proposal.changedFields,
                occurredAt: params.now,
            },
        ],
    };
}

function formatNumber(value: number): string {
    return new Intl.NumberFormat("th-TH").format(value);
}

function bodyTypeLabel(value: string): string {
    return {
        sedan: "รถเก๋ง",
        hatchback: "รถแฮตช์แบ็ก",
        "mpv-suv": "รถ SUV/MPV",
        "pickup-truck": "รถกระบะ",
    }[value] ?? value;
}

export function describeWishlistProfileProposal(
    input: RecommendationProfile
): string | null {
    const proposal =
        adaptRecommendationProfile(input).activeCycle.pendingWishlistProposal;
    if (!proposal) return null;
    const criteria = proposal.proposedCriteria;
    const descriptions: string[] = [];

    if (
        proposal.changedFields.includes("preferredBrands") &&
        criteria.preferredBrands.length
    ) {
        descriptions.push(`ยี่ห้อ ${criteria.preferredBrands.join(", ")}`);
    }
    if (
        proposal.changedFields.includes("preferredBodyTypes") &&
        criteria.preferredBodyTypes.length
    ) {
        descriptions.push(
            criteria.preferredBodyTypes.map(bodyTypeLabel).join(", ")
        );
    }
    if (
        proposal.changedFields.includes("budgetMax") &&
        criteria.budgetMax !== null
    ) {
        descriptions.push(
            `งบไม่เกิน ${formatNumber(criteria.budgetMax)} บาท`
        );
    }
    if (
        (proposal.changedFields.includes("yearMin") ||
            proposal.changedFields.includes("yearMax")) &&
        criteria.yearMin !== null &&
        criteria.yearMax !== null
    ) {
        descriptions.push(
            criteria.yearMin === criteria.yearMax
                ? `ปี ${criteria.yearMin}`
                : `ปี ${criteria.yearMin}–${criteria.yearMax}`
        );
    }
    if (
        proposal.changedFields.includes("transmission") &&
        criteria.transmission
    ) {
        descriptions.push(
            criteria.transmission === "auto"
                ? "เกียร์ออโต้"
                : "เกียร์ธรรมดา"
        );
    }
    if (
        proposal.changedFields.includes("maxMileage") &&
        criteria.maxMileage !== null
    ) {
        descriptions.push(
            `เลขไมล์ไม่เกิน ${formatNumber(criteria.maxMileage)} กม.`
        );
    }

    const count = proposal.sourceVehicleIds.length;
    return `จากรถที่เก็บไว้ ${count} คัน ระบบพบแนวที่สนใจเป็น ${descriptions.join(
        " · "
    )} ต้องการใช้เงื่อนไขเหล่านี้เป็นความต้องการหลักและดูตัวเลือกใหม่ต่อไหม`;
}
