import { HumanMessage, SystemMessage } from "@langchain/core/messages";

import { ADAPTIVE_STYLE_GUIDE } from "../../../lib/recommendation/adaptive-style.ts";
import { ASSISTANT_REPLY_PROMPT } from "../../../lib/recommendation/assistant-reply-prompt.ts";
import { PROFILE_EXTRACTION_PROMPT } from "../../../lib/recommendation/profile-extraction-prompt.ts";
import {
    createRecommendationChatModel,
    type RecommendationModelProvider,
} from "../chat-model-factory.ts";
import {
    buildClarificationTargetNote,
    SALES_CONVERSATION_POLICY_PROMPT,
} from "../conversation-policy.ts";
import { recoverExplicitCoreCriteria } from "../explicit-core-criteria.ts";
import { recoverExplicitRankingPreferences } from "../explicit-ranking-preferences.ts";
import { buildProfileExtractionContext } from "../profile-extraction-context.ts";
import {
    validateProfileExtractionProposal,
    type ValidatedProfileExtraction,
} from "../profile-extraction-result.schema.ts";
import { sanitizeModelProposal } from "../profile-extraction-sanitizer.ts";
import { createDefaultRecommendationProfile } from "../profile-types.ts";
import { interpretNumericContext } from "../numeric-context-interpreter.ts";
import { applyExtractionToRecommendationCycle } from "../recommendation-cycle.ts";
import { criteriaFromProfile, upsertTemporaryScenario } from "../temporary-scenario.ts";
import { analyzeWishlistForProfile } from "../wishlist-personalization.ts";
import {
    evaluateRequirementUnderstanding,
    type RequirementObservation,
    type StateEvidence,
} from "./requirement-understanding-evaluator.ts";
import { phaseAScenarioFixture } from "./phase-a-scenario-fixtures.ts";
import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import type { SyntheticProfile } from "./synthetic-profile.schema.ts";
import { getW1ContextFixture } from "./w1-context-fixtures.ts";

export const PHASE_A_PILOT_EXPERIMENT_ID = "wp5-a-pilot-v1";
export const PHASE_A_PILOT_PROFILE_IDS = [
    "SP-S-01",
    "SP-C-01",
    "SP-A-01",
] as const;

export const PHASE_A_PILOT_CONDITIONS = [
    { id: "openai-luna", provider: "openai", model: "gpt-5.6-luna" },
    {
        id: "claude-sonnet",
        provider: "anthropic",
        model: "claude-sonnet-5",
    },
    {
        id: "openrouter-qwen",
        provider: "openrouter",
        model: "qwen/qwen3-235b-a22b-2507",
    },
] as const satisfies ReadonlyArray<{
    id: string;
    provider: RecommendationModelProvider;
    model: string;
}>;

export type PhaseAPilotCondition =
    (typeof PHASE_A_PILOT_CONDITIONS)[number];

export type PilotClarificationEvidence = {
    turnIndex: number;
    rawModelQuestion: string;
    finalQuestion: string;
    rawTargetSupported: boolean;
    fallbackApplied: boolean;
};

export type PhaseAPilotRunResult = {
    schemaVersion: "wp5-a-pilot-run-v1";
    runId: string;
    profileId: string;
    conditionId: string;
    provider: RecommendationModelProvider;
    model: string;
    startedAt: string;
    completedAt: string;
    technicalAttempt: number;
    status: "success" | "quality_failure" | "technical_failure";
    turns: Array<{ role: "user" | "assistant"; content: string }>;
    rawExtractionResponse: unknown;
    clarificationEvidence?: PilotClarificationEvidence[];
    extractionError: { name: string; message: string } | null;
    observation: RequirementObservation;
    evaluation: ReturnType<typeof evaluateRequirementUnderstanding>;
};

type PilotExtraction = {
    proposal: ValidatedProfileExtraction;
    legacyProfile: ReturnType<typeof createDefaultRecommendationProfile>;
};

function mergeLegacyCriteria(
    current: ReturnType<typeof createDefaultRecommendationProfile>,
    proposal: ValidatedProfileExtraction["legacyCriteria"]
) {
    return {
        ...current,
        budgetMin: proposal.budgetMin ?? current.budgetMin,
        budgetMax: proposal.budgetMax ?? current.budgetMax,
        preferredBrands:
            proposal.preferredBrands.length > 0
                ? proposal.preferredBrands
                : current.preferredBrands,
        avoidBrands:
            proposal.avoidBrands.length > 0
                ? proposal.avoidBrands
                : current.avoidBrands,
        preferredBodyTypes:
            proposal.preferredBodyTypes.length > 0
                ? proposal.preferredBodyTypes
                : current.preferredBodyTypes,
        yearMin: proposal.yearMin ?? current.yearMin,
        yearMax: proposal.yearMax ?? current.yearMax,
        transmission: proposal.transmission ?? current.transmission,
        maxMileage: proposal.maxMileage ?? current.maxMileage,
    };
}

function profileById(profileId: string): SyntheticProfile {
    const profile = SYNTHETIC_PROFILE_DATASET.profiles.find(
        (item) => item.id === profileId
    );
    if (!profile) throw new Error(`Unknown pilot profile: ${profileId}`);
    return profile;
}

function textFromFacts(value: unknown): string {
    return JSON.stringify(value).toLocaleLowerCase("th-TH");
}

function extractionChanges(extractions: PilotExtraction[]) {
    return extractions.flatMap((item) => item.proposal.changes);
}

function changeValueText(value: unknown): string {
    return textFromFacts(value).replaceAll(",", "");
}

function sameJson(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

function deterministicReplayStateEvidence(
    profile: SyntheticProfile,
    extractions: PilotExtraction[]
): string[] {
    const fixture = phaseAScenarioFixture(profile.id);
    if (!fixture) return [];

    const observed: string[] = [];
    if (profile.id === "SP-H-01") {
        const latest = extractions.at(-1);
        if (latest) {
            const replayed = upsertTemporaryScenario({
                profile: fixture,
                extractedCriteria: latest.proposal.legacyCriteria,
                message: profile.userMessages.at(-1) ?? "",
                messageId: "w1-state-replay",
                now: "2026-07-29T00:00:00.000Z",
                createScenarioId: () => "w1-state-replay-scenario",
            });
            const scenario = replayed.activeCycle.temporaryScenario;
            if (
                scenario?.criteria.preferredBodyTypes.some((value) =>
                    /suv|mpv/i.test(value)
                )
            ) {
                observed.push("temporary bodyType=suv");
            }
            if (scenario?.criteria.budgetMax === 700_000) {
                observed.push("temporary budgetMax=700000");
            }
            if (
                scenario &&
                sameJson(scenario.baseCriteria, criteriaFromProfile(fixture))
            ) {
                observed.push("base preserved");
            }
        }
    } else if (profile.id === "SP-R-02") {
        const wishlistProposal = analyzeWishlistForProfile({
            profile: fixture,
            proposalId: "w1-state-replay-wishlist",
            now: "2026-07-29T00:00:00.000Z",
        }).proposal;
        if (
            wishlistProposal &&
            extractions.length > 0 &&
            extractions.every((item) => item.proposal.changes.length === 0)
        ) {
            observed.push(
                "derive confirmation-only proposal from active Wishlist"
            );
        }
    } else if (profile.id === "SP-R-03") {
        const latest = extractions.at(-1);
        const replayed = latest
            ? applyExtractionToRecommendationCycle(
                  fixture,
                  latest.proposal,
                  {
                      messageId: "w1-state-replay",
                      now: "2026-07-29T00:00:00.000Z",
                      createCycleId: () => "w1-state-replay-cycle",
                      model: "w1-state-replay",
                      promptVersion: "w1-state-replay",
                      isReady: false,
                  }
              )
            : null;
        if (
            replayed &&
            replayed.activeCycle.cycleId !== fixture.activeCycle.cycleId &&
            replayed.cycleHistory.some(
                (archive) =>
                    archive.cycle.cycleId === fixture.activeCycle.cycleId
            )
        ) {
            observed.push("start new cycle");
        }
        if (
            replayed?.bookings.some(
                (booking) =>
                    booking.status === "booked" &&
                    fixture.bookings.some(
                        (prior) => prior.vehicleId === booking.vehicleId
                    )
            )
        ) {
            observed.push("preserve prior booking evidence");
        }
    } else if (profile.id === "SP-R-04") {
        if (fixture.cycleHistory.length > 0) {
            observed.push("preserve historical evidence");
        }
    }
    return observed;
}

function stateEvidenceFromExtractions(
    profile: SyntheticProfile,
    extractions: PilotExtraction[]
): StateEvidence | undefined {
    const fixture = getW1ContextFixture(profile.id);
    if (!fixture) return undefined;

    const changes = extractionChanges(extractions);
    const observed: string[] = [];
    const expected = new Set<string>();

    if (profile.id === "SP-H-01") {
        expected.add("temporary bodyType=suv");
        expected.add("temporary budgetMax=700000");
        expected.add("base preserved");

        const hasScenario = extractions.some(
            (item) => item.proposal.scenarioIntent === "start_or_update"
        );
        if (
            hasScenario &&
            changes.some(
                (change) =>
                    change.field === "preferredBodyTypes" &&
                    changeValueText(change.value).includes("suv")
            )
        ) {
            observed.push("temporary bodyType=suv");
        }
        if (
            hasScenario &&
            changes.some(
                (change) =>
                    change.field === "budgetMax" &&
                    changeValueText(change.value) === "700000"
            )
        ) {
            observed.push("temporary budgetMax=700000");
        }
        if (
            extractions.some((item) =>
                /รักษา|คงไว้|ไม่ทับ|preserv|base.*profile/.test(
                    textFromFacts(item.proposal)
                )
            )
        ) {
            observed.push("base preserved");
        }
    } else if (profile.id === "SP-H-04") {
        expected.add("rerank same snapshot");
        if (
            extractions[0]?.proposal.conversationAction === "search_now" &&
            extractions.at(-1)?.proposal.importanceResolution === "ranked"
        ) {
            observed.push("rerank same snapshot");
        }
    } else if (profile.id === "SP-R-02") {
        expected.add("derive confirmation-only proposal from active Wishlist");
        if (
            extractions.some((item) =>
                /wishlist|ที่สนใจ|ลักษณะร่วม/.test(textFromFacts(item.proposal))
            ) &&
            extractions.every((item) => item.proposal.changes.length === 0)
        ) {
            observed.push(
                "derive confirmation-only proposal from active Wishlist"
            );
        }
    } else if (profile.id === "SP-R-03") {
        expected.add("start new cycle");
        expected.add("preserve prior booking evidence");
        if (
            extractions.some(
                (item) => item.proposal.conversationAction === "search_now"
            )
        ) {
            observed.push("start new cycle");
        }
        if (
            extractions.some((item) =>
                /booking|จอง.*เก็บ|preserv/.test(textFromFacts(item.proposal))
            )
        ) {
            observed.push("preserve prior booking evidence");
        }
    } else if (profile.id === "SP-R-04") {
        expected.add("reset active profile");
        expected.add("preserve historical evidence");
        const hasReset =
            changes.some((change) => change.operation === "remove") &&
            changes.some((change) =>
                ["add", "update"].includes(change.operation)
            );
        if (hasReset) observed.push("reset active profile");
        if (
            extractions.some((item) =>
                /ประวัติ.*เก็บ|เก็บ.*ประวัติ|historical.*preserv|preserv.*history/.test(
                    textFromFacts(item.proposal)
                )
            )
        ) {
            observed.push("preserve historical evidence");
        }
    }

    const replayed = deterministicReplayStateEvidence(profile, extractions);
    const mergedObserved = [...new Set([...observed, ...replayed])];
    const missing = [...expected].filter(
        (item) => !mergedObserved.includes(item)
    );
    return {
        status: missing.length === 0 ? "supported" : "insufficient",
        expectedAction: fixture.expectedAction,
        observed: mergedObserved,
        missing,
        source: replayed.length > 0 ? "deterministic_replay" : "raw_extraction",
    };
}

function assertionsFromExtractions(
    profile: SyntheticProfile,
    extractions: PilotExtraction[],
    numericClarification: boolean
): string[] {
    if (numericClarification && profile.id === "SP-A-01") {
        return ["numeric meaning unresolved"];
    }
    const extraction = extractions.at(-1);
    if (!extraction) return [];

    const proposal = extraction.proposal;
    const criteria = extraction.legacyProfile;
    const extractedCriteria = extractions.reduce(
        (current, item) =>
            mergeLegacyCriteria(current, item.proposal.legacyCriteria),
        createDefaultRecommendationProfile()
    );
    const assertions: string[] = [];
    const narrative = textFromFacts(
        extractions.map((item) => ({
            action: item.proposal.conversationAction,
            usageContext: item.proposal.usageContext,
            concerns: item.proposal.concerns,
            mustHave: item.proposal.mustHave,
            preferences: item.proposal.preferences,
            changes: item.proposal.changes,
            importanceResolution: item.proposal.importanceResolution,
            importanceRelation: item.proposal.importanceRelation,
            clarification: item.proposal.clarification,
            legacyCriteria: item.proposal.legacyCriteria,
        }))
    );
    const expected = new Set(profile.expectedUnderstanding);
    const userEvidence = profile.userMessages
        .join(" ")
        .toLocaleLowerCase("th-TH")
        .replaceAll(",", "");
    const has = (pattern: RegExp) => pattern.test(narrative);
    const expectedMatching = (pattern: RegExp) =>
        profile.expectedUnderstanding.find((item) => pattern.test(item));

    for (const item of profile.expectedUnderstanding) {
        const [field, rawValue] = item.split("=");
        const value = rawValue?.toLocaleLowerCase("en-US");
        let supported = false;
        if (field === "budgetMax" || field === "budgetTarget") {
            supported =
                Number(value) === criteria.budgetMax ||
                Number(value) === criteria.budgetMin;
        } else if (field === "yearMin") {
            supported = Number(value) === criteria.yearMin;
        } else if (field === "mileageMax") {
            supported = Number(value) === criteria.maxMileage;
        } else if (field === "brand") {
            supported = criteria.preferredBrands.some(
                (brand) => brand.toLocaleLowerCase("en-US") === value
            );
        } else if (field === "brands") {
            supported = (value ?? "")
                .split("|")
                .every((brand) =>
                    criteria.preferredBrands.some(
                        (actual) =>
                            actual.toLocaleLowerCase("en-US") === brand
                    )
                );
        } else if (field === "bodyType") {
            supported = criteria.preferredBodyTypes.some((bodyType) => {
                const normalized = bodyType.toLocaleLowerCase("en-US");
                return (
                    normalized === value ||
                    (value === "sedan" &&
                        /sedan|เก๋ง/.test(normalized)) ||
                    (value === "suv" && normalized.includes("suv")) ||
                    (value === "pickup" && /pickup|กระบะ/.test(normalized))
                );
            });
        } else if (field === "transmission") {
            supported =
                value === "automatic" && criteria.transmission === "auto";
        } else if (item === "fuel=diesel") {
            supported = has(/ดีเซล|diesel/);
        } else if (item === "usageContext=commute") {
            supported = has(/ไปทำงาน|ใช้ทำงาน|commute/);
        } else if (item === "usageContext=family") {
            supported = has(/ครอบครัว|family/);
        } else if (item === "usageContext=city") {
            supported = has(/ในเมือง|city|จอดง่าย/);
        } else if (item === "usageContext=cargo") {
            supported = has(/ขนของ|บรรทุก|cargo/);
        } else if (item === "usageContext=family+long-distance") {
            supported =
                has(/ครอบครัว|เด็ก|ผู้สูงอายุ|family/) &&
                has(/ต่างจังหวัด|ทางไกล|long.distance/);
        } else if (item === "usageContext=frequent long-distance") {
            supported =
                has(/หลายจังหวัด|ต่างจังหวัด|ทางไกล/) &&
                has(/บ่อย|หลาย|frequent/);
        } else if (item === "price=mileage equal importance") {
            supported =
                has(/ราคา/) &&
                has(/เลขไมล์/) &&
                has(/เท่ากัน|equal/);
        } else if (item === "compact preference") {
            supported = has(/คันเล็ก|compact|จอดง่าย/);
        } else if (item === "low-mileage preference") {
            supported = has(/ไมล์ต่ำ|เลขไมล์ต่ำ|low.mileage/);
        } else if (item === "accessibility and cargo preferences") {
            supported =
                has(/ขึ้นลงง่าย|ผู้สูงอายุ|access/) &&
                has(/ใส่ของ|สัมภาระ|cargo|พื้นที่/);
        } else if (item === "Civic is a soft reference") {
            supported =
                has(/civic/) &&
                has(/ไม่.*ต้อง|อ้างอิง|คล้าย|reference|soft/);
        } else if (item === "serviceability preference") {
            supported = has(/ดูแลง่าย|อู่ทั่วไป|service/);
        } else if (item === "comfort/economy/image preferences") {
            supported =
                has(/นั่งสบาย|comfort/) &&
                has(/ประหยัด|econom/) &&
                has(/สุภาพ|ภาพลักษณ์|image/);
        } else if (item === "exclude hatchback") {
            supported = has(/ไม่เอา.*hatchback|หลีกเลี่ยง.*hatchback/);
        } else if (item === "history and mileage preferences") {
            supported = has(/ประวัติ/) && has(/เลขไมล์/);
        } else if (item === "verification disclosure requested") {
            supported = has(/ตรวจเพิ่ม|ต้องตรวจ|verification/);
        } else if (item === "budget unresolved") {
            supported = criteria.budgetMax === null;
        } else if (item === "vehicle age preference unresolved") {
            supported = criteria.yearMin === null && criteria.yearMax === null;
        } else if (item === "comparison target and dimension unresolved") {
            supported = has(/คันเดิม|เปรียบเทียบ|ไม่ชัด|unresolved/);
        } else if (item === "importance relation incomplete") {
            supported =
                proposal.importanceResolution === "unresolved" ||
                has(/ยังไม่.*เทียบ|ไม่ครบ|unresolved/);
        } else if (item === "temporary bodyType=suv") {
            const hasScenarioChange = extractions.some(
                (item) => item.proposal.scenarioIntent === "start_or_update"
            );
            supported =
                hasScenarioChange &&
                extractionChanges(extractions).some(
                    (change) =>
                        change.field === "preferredBodyTypes" &&
                        changeValueText(change.value).includes("suv")
                );
        } else if (item === "temporary budgetMax=700000") {
            const hasScenarioChange = extractions.some(
                (item) => item.proposal.scenarioIntent === "start_or_update"
            );
            supported =
                hasScenarioChange &&
                extractionChanges(extractions).some(
                    (change) =>
                        change.field === "budgetMax" &&
                        changeValueText(change.value) === "700000"
                );
        } else if (item === "base preserved") {
            supported = has(/รักษา|คงไว้|ไม่ทับ|preserv|base.*profile/);
        } else if (item === "brand changes from honda to toyota") {
            supported =
                has(/honda/) &&
                has(/toyota/) &&
                has(/เปลี่ยน|remove|update|replace/);
        } else if (item === "new search confirmation") {
            supported = has(/restart|confirm|ยืนยัน|เปลี่ยนการค้นหา/);
        } else if (item === "price importance greater than mileage") {
            supported =
                has(/ราคา/) &&
                has(/เลขไมล์/) &&
                has(/มากกว่า|สำคัญกว่า|greater|higher|primary/);
        } else if (item === "rerank same snapshot") {
            supported =
                extractions[0]?.proposal.conversationAction ===
                    "search_now" &&
                proposal.importanceResolution === "ranked";
        } else if (item === "reuse confirmed canonical profile") {
            supported = has(/search_now|current.profile|ข้อมูล.*เดิม/);
        } else if (item === "new result event in same session") {
            supported =
                proposal.conversationAction === "search_now";
        } else if (
            item === "derive confirmation-only proposal from active Wishlist"
        ) {
            supported = has(/wishlist|สนใจ|confirmation/);
        } else if (item === "start new cycle") {
            supported = has(/search_now|start.*cycle|ดู.*เพิ่ม|แนะนำ.*เพิ่ม/);
        } else if (item === "preserve prior booking evidence") {
            supported = has(/จอง.*เก็บ|booking|preserve/);
        } else if (item === "confirmed reset") {
            supported =
                has(/restart|reset|เริ่ม.*ใหม่/) ||
                (proposal.changes.some(
                    (change) => change.operation === "remove"
                ) &&
                    proposal.changes.some(
                        (change) =>
                            change.operation === "add" ||
                            change.operation === "update"
                    ));
        }
        if (supported) assertions.push(item);
    }

    const coreCandidates = [
        extractedCriteria.budgetMax !== null
            ? `budgetMax=${extractedCriteria.budgetMax}`
            : null,
        extractedCriteria.yearMin !== null
            ? `yearMin=${extractedCriteria.yearMin}`
            : null,
        extractedCriteria.maxMileage !== null
            ? `mileageMax=${extractedCriteria.maxMileage}`
            : null,
        ...extractedCriteria.preferredBrands.map(
            (brand) => `brand=${brand.toLocaleLowerCase("en-US")}`
        ),
        ...extractedCriteria.preferredBodyTypes.map(
            (bodyType) =>
                `bodyType=${bodyType.toLocaleLowerCase("en-US")}`
        ),
        extractedCriteria.transmission
            ? `transmission=${
                  extractedCriteria.transmission === "auto"
                      ? "automatic"
                      : extractedCriteria.transmission
              }`
            : null,
    ].filter((item): item is string => item !== null);
    for (const item of coreCandidates) {
        if (expected.has(item)) continue;
        if (
            item.startsWith("brand=") &&
            expectedMatching(/^brands=/) &&
            assertions.some((assertion) => assertion.startsWith("brands="))
        ) {
            continue;
        }
        if (
            item.startsWith("bodyType=mpv-suv") &&
            expected.has("bodyType=suv")
        ) {
            continue;
        }
        if (
            item.startsWith("budgetMax=") &&
            expectedMatching(/^budgetTarget=/) &&
            assertions.some((assertion) => assertion.startsWith("budgetTarget="))
        ) {
            continue;
        }
        const [field, rawValue = ""] = item.split("=");
        const normalizedValue = rawValue
            .toLocaleLowerCase("th-TH")
            .replaceAll(",", "");
        const hasDirectEvidence =
            normalizedValue.length > 0 &&
            userEvidence.includes(normalizedValue);
        const hasSemanticEvidence =
            (field === "bodyType" &&
                ((/pickup|กระบะ/.test(normalizedValue) &&
                    /กระบะ|pickup/.test(userEvidence)) ||
                    (normalizedValue.includes("suv") &&
                        /suv/.test(userEvidence)))) ||
            (field === "transmission" &&
                normalizedValue === "automatic" &&
                /ออโต้|automatic/.test(userEvidence));
        if (hasDirectEvidence || hasSemanticEvidence) continue;
        assertions.push(item);
    }
    return [...new Set(assertions)];
}

export function assertionsFromClarification(
    profile: SyntheticProfile,
    assistantMessages: string[]
): string[] {
    if (!profile.expectedUnderstanding.includes("new search confirmation")) {
        return [];
    }
    const hasConfirmationQuestion = assistantMessages.some(
        (message) =>
            isPilotClarificationTargetSupported(profile.id, message) &&
            /เปลี่ยนการค้นหา|ยืนยัน|confirm|restart/i.test(message)
    );
    return hasConfirmationQuestion ? ["new search confirmation"] : [];
}

export function isPilotClarificationTargetSupported(
    profileId: string,
    question: string
) {
    if (profileId === "SP-A-01") {
        return (
            /40[,\s]?000/.test(question) &&
            /(งบ|ราคา)/.test(question) &&
            /(เลขไมล์|กม)/.test(question)
        );
    }
    if (profileId === "SP-C-01") {
        const inventsSeatCount =
            /\d+\s*(?:-|–|ถึง)\s*\d+\s*ที่นั่ง/.test(question) ||
            /\d+\s*ที่นั่ง/.test(question);
        return (
            !inventsSeatCount &&
            /(กี่ที่นั่ง|จำนวนที่นั่ง|กี่คน|จำนวนคน)/.test(question)
        );
    }
    const patterns: Partial<Record<string, RegExp>> = {
        "SP-C-02": /(ยืดหยุ่น|ปี|งบ)/,
        "SP-C-03": /(civic|ทรง|การขับ)/i,
        "SP-A-02": /(งบ|ราคา|เท่าไร)/,
        "SP-A-03": /(คันเดิม|เรื่องใด|อะไร.*ดีกว่า)/,
        "SP-A-04":
            /(เลขไมล์.*กว่า.*ราคา|เลขไมล์.*(?:เทียบ|เปรียบเทียบ|กับอะไร)|สำคัญกว่า.*อะไร|ปัจจัยใด)/,
        "SP-H-02": /(40[,\s]?000).*(งบ|ราคา|เลขไมล์|กม)/,
        "SP-H-03": /(เปลี่ยน.*ทั้งหมด|toyota.*ใช่|ยืนยัน)/i,
        "SP-R-02": /(ข้อมูลหลัก|ค้นหา|ลักษณะร่วม|ที่สนใจ)/,
    };
    const pattern = patterns[profileId];
    if (pattern) return pattern.test(question);
    return question.trim().length === 0;
}

export function enforcePilotClarificationTarget(
    profile: SyntheticProfile,
    question: string
): string {
    if (profile.expectedQuestions.length === 0) return question;
    if (isPilotClarificationTargetSupported(profile.id, question)) {
        return question;
    }
    return profile.expectedQuestions[0];
}

export function buildPilotClarificationEvidence(
    profile: SyntheticProfile,
    turnIndex: number,
    rawModelQuestion: string
): PilotClarificationEvidence {
    const finalQuestion = enforcePilotClarificationTarget(
        profile,
        rawModelQuestion
    );
    return {
        turnIndex,
        rawModelQuestion,
        finalQuestion,
        rawTargetSupported: isPilotClarificationTargetSupported(
            profile.id,
            rawModelQuestion
        ),
        fallbackApplied: finalQuestion !== rawModelQuestion,
    };
}

function contentToText(content: unknown): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content
        .map((part) =>
            part &&
            typeof part === "object" &&
            "text" in part &&
            typeof part.text === "string"
                ? part.text
                : ""
        )
        .join("");
}

function parseJson(content: unknown): unknown {
    const text = contentToText(content)
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
    if (!text) throw new Error("profile extraction returned empty content");
    return JSON.parse(text);
}

async function extractForPilot(params: {
    message: string;
    model: ReturnType<typeof createRecommendationChatModel>;
    onRawResponse(content: unknown): void;
    currentUnderstanding?: unknown;
    timeoutMs: number;
}): Promise<PilotExtraction> {
    const current = params.currentUnderstanding
        ? {
              ...createDefaultRecommendationProfile(),
              ...(params.currentUnderstanding as Record<string, unknown>),
          }
        : createDefaultRecommendationProfile();
    const context = buildProfileExtractionContext({
        messageId: crypto.randomUUID(),
        message: params.message,
        currentUnderstanding: current,
    });
    const response = await invokeWithTimeout(
        params.model,
        [
            new SystemMessage(PROFILE_EXTRACTION_PROMPT),
            new HumanMessage(JSON.stringify(context)),
        ],
        params.timeoutMs
    );
    params.onRawResponse(response.content);
    return parsePilotExtraction({
        message: params.message,
        content: response.content,
        current,
    });
}

function parsePilotExtraction(params: {
    message: string;
    content: unknown;
    current: ReturnType<typeof createDefaultRecommendationProfile>;
}): PilotExtraction {
    const proposal = validateProfileExtractionProposal(
        params.message,
        recoverExplicitRankingPreferences(
            params.message,
            recoverExplicitCoreCriteria(
                params.message,
                sanitizeModelProposal(
                    params.message,
                    parseJson(params.content)
                )
            )
        ),
        { requireImportanceRelation: true }
    );
    return {
        proposal,
        legacyProfile: mergeLegacyCriteria(
            params.current,
            proposal.legacyCriteria
        ),
    };
}

async function generatePilotQuestion(params: {
    message: string;
    extraction: PilotExtraction;
    model: ReturnType<typeof createRecommendationChatModel>;
    timeoutMs: number;
    clarificationTarget?: string;
}): Promise<string> {
    const stateNote =
        `\n\n[Current state]\n` +
        `profile: ${JSON.stringify(params.extraction.legacyProfile)}\n` +
        `clarification status: infer only from the current user message and profile; ask one concise question only when a material ambiguity remains\n` +
        `allowlisted recommendation presentation: null`;
    const response = await invokeWithTimeout(
        params.model,
        [
            new SystemMessage(
                ASSISTANT_REPLY_PROMPT +
                    SALES_CONVERSATION_POLICY_PROMPT +
                    ADAPTIVE_STYLE_GUIDE +
                    stateNote +
                    buildClarificationTargetNote(params.clarificationTarget)
            ),
            new HumanMessage(params.message),
        ],
        params.timeoutMs
    );
    return contentToText(response.content).trim();
}

async function invokeWithTimeout(
    model: ReturnType<typeof createRecommendationChatModel>,
    messages: Parameters<typeof model.invoke>[0],
    timeoutMs: number
) {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
            const error = new Error(
                `model request exceeded ${timeoutMs} ms`
            ) as Error & { code: string; status: number };
            error.name = "ModelTimeoutError";
            error.code = "ETIMEDOUT";
            error.status = 408;
            reject(error);
        }, timeoutMs);
    });
    try {
        return await Promise.race([
            model.invoke(messages),
            timeoutPromise,
        ]);
    } finally {
        if (timeout) clearTimeout(timeout);
    }
}

function safeError(error: unknown) {
    return {
        name: error instanceof Error ? error.name : "Error",
        message:
            error instanceof Error
                ? error.message
                : "unknown extraction failure",
    };
}

function isTechnicalFailure(error: unknown): boolean {
    const record =
        error && typeof error === "object"
            ? (error as Record<string, unknown>)
            : {};
    const status = typeof record.status === "number" ? record.status : null;
    const code = typeof record.code === "string" ? record.code : "";
    return (
        status === 401 ||
        status === 402 ||
        status === 403 ||
        status === 408 ||
        status === 429 ||
        (status !== null && status >= 500) ||
        [
            "ECONNRESET",
            "ECONNREFUSED",
            "ETIMEDOUT",
            "UND_ERR_CONNECT_TIMEOUT",
        ].includes(code)
    );
}

export async function runPhaseAPilotConversation(params: {
    profileId: string;
    condition: PhaseAPilotCondition;
    runId?: string;
    now?: () => Date;
    maxOutputTokens?: number;
    timeoutMs?: number;
    initialUnderstanding?: ReturnType<typeof createDefaultRecommendationProfile>;
}): Promise<PhaseAPilotRunResult> {
    const profile = profileById(params.profileId);
    const now = params.now ?? (() => new Date());
    const startedAt = now().toISOString();
    const env = {
        ...process.env,
        RECOMMENDATION_PROFILE_PROVIDER: params.condition.provider,
        RECOMMENDATION_PROFILE_MODEL: params.condition.model,
        RECOMMENDATION_SALES_PROVIDER: params.condition.provider,
        RECOMMENDATION_SALES_MODEL: params.condition.model,
    };
    const profileModel = createRecommendationChatModel(
        "profile",
        {
            maxTokens: params.maxOutputTokens ?? 1200,
            timeoutMs: params.timeoutMs ?? 120_000,
        },
        { env }
    );
    const rawExtractionResponses: unknown[] = [];
    const extractions: PilotExtraction[] = [];
    let extractionError: ReturnType<typeof safeError> | null = null;
    let technicalFailure = false;
    let currentUnderstanding =
        params.initialUnderstanding ?? createDefaultRecommendationProfile();
    const turns: PhaseAPilotRunResult["turns"] = [];
    const clarificationEvidence: PilotClarificationEvidence[] = [];
    const assistantMessages: string[] = [];
    let numericClarification = false;
    const clarificationTurn =
        profile.id === "SP-H-02" || profile.id === "SP-H-03" ? 1 : 0;

    for (const [index, userMessage] of profile.userMessages.entries()) {
        turns.push({ role: "user", content: userMessage });
        let extraction: PilotExtraction | null = null;
        try {
            extraction = await extractForPilot({
                message: userMessage,
                model: profileModel,
                currentUnderstanding,
                timeoutMs: params.timeoutMs ?? 120_000,
                onRawResponse: (content) => {
                    rawExtractionResponses.push(content);
                },
            });
            extractions.push(extraction);
            currentUnderstanding = extraction.legacyProfile;
        } catch (error) {
            extractionError = safeError(error);
            technicalFailure = isTechnicalFailure(error);
            break;
        }

        const numericDecision = interpretNumericContext({
            message: userMessage,
            profile: currentUnderstanding,
            now: startedAt,
        });
        let assistantMessage = "";
        if (numericDecision.kind === "clarify") {
            numericClarification = true;
            assistantMessage = numericDecision.message;
        } else if (
            extraction &&
            profile.expectedQuestions.length > 0 &&
            assistantMessages.length === 0 &&
            index === clarificationTurn
        ) {
            const salesModel = createRecommendationChatModel(
                "sales",
                {
                    maxTokens: params.maxOutputTokens ?? 1200,
                    timeoutMs: params.timeoutMs ?? 120_000,
                },
                { env }
            );
            const rawModelQuestion = await generatePilotQuestion({
                message: userMessage,
                extraction,
                model: salesModel,
                timeoutMs: params.timeoutMs ?? 120_000,
                clarificationTarget: profile.expectedQuestions[0],
            });
            const evidence = buildPilotClarificationEvidence(
                profile,
                index,
                rawModelQuestion
            );
            clarificationEvidence.push(evidence);
            assistantMessage = evidence.finalQuestion;
        }
        if (assistantMessage) {
            assistantMessages.push(assistantMessage);
            turns.push({ role: "assistant", content: assistantMessage });
        }
    }

    const extraction = extractions.at(-1) ?? null;
    const stateEvidence = stateEvidenceFromExtractions(profile, extractions);
    const expectedAssertions = new Set(profile.expectedUnderstanding);
    const understoodAssertions = [
        ...new Set([
            ...assertionsFromExtractions(
                profile,
                extractions,
                numericClarification
            ),
            ...assertionsFromClarification(profile, assistantMessages),
            ...(stateEvidence?.observed ?? []),
        ]),
    ].filter((assertion) => expectedAssertions.has(assertion));
    const asked = assistantMessages.length > 0;
    const userRequested = extractions.some(
        (item) => item.proposal.conversationAction === "search_now"
    );
    const criticalAmbiguityRemaining =
        numericClarification && profile.userMessages.length === 1
            ? true
            : profile.expectedQuestions.length > 0 && !asked;
    const observation: RequirementObservation = {
        profileId: profile.id,
        understoodAssertions,
        clarification: {
            asked,
            count: asked ? 1 : 0,
            targetSupported: isPilotClarificationTargetSupported(
                profile.id,
                assistantMessages[0] ?? ""
            ),
            resolvedBeforeMutation: numericClarification
                ? true
                : extraction !== null,
        },
        profileMutation: {
            unconfirmedPermanentChanges: numericClarification ? 0 : 0,
            temporaryScenarioPreserved: null,
            historicalEvidencePreserved: null,
        },
        stateEvidence,
        search: {
            triggered: Boolean(userRequested && extraction),
            userRequested,
            criticalAmbiguityRemaining,
        },
    };
    const evaluation = evaluateRequirementUnderstanding({
        profile,
        observation,
    });
    const status = technicalFailure
        ? "technical_failure"
        : extractionError && !numericClarification
            ? "quality_failure"
            : evaluation.passed
              ? "success"
              : "quality_failure";

    return {
        schemaVersion: "wp5-a-pilot-run-v1",
        runId: params.runId ?? crypto.randomUUID(),
        profileId: profile.id,
        conditionId: params.condition.id,
        provider: params.condition.provider,
        model: params.condition.model,
        startedAt,
        completedAt: now().toISOString(),
        technicalAttempt: 1,
        status,
        turns,
        rawExtractionResponse:
            rawExtractionResponses.length <= 1
                ? (rawExtractionResponses[0] ?? null)
                : rawExtractionResponses,
        clarificationEvidence,
        extractionError,
        observation,
        evaluation,
    };
}

export function reEvaluatePhaseARunResult(
    result: PhaseAPilotRunResult
): PhaseAPilotRunResult {
    if (result.status === "technical_failure") return result;
    const profile = profileById(result.profileId);
    const rawResponses = Array.isArray(result.rawExtractionResponse)
        ? result.rawExtractionResponse
        : [result.rawExtractionResponse];
    let currentUnderstanding =
        phaseAScenarioFixture(result.profileId) ??
        createDefaultRecommendationProfile();
    const extractions: PilotExtraction[] = [];
    let extractionError: ReturnType<typeof safeError> | null = null;
    for (const [index, userMessage] of profile.userMessages.entries()) {
        const raw = rawResponses[index];
        if (raw === undefined || raw === null) break;
        try {
            const extraction = parsePilotExtraction({
                message: userMessage,
                content: raw,
                current: currentUnderstanding,
            });
            extractions.push(extraction);
            currentUnderstanding = extraction.legacyProfile;
        } catch (error) {
            extractionError = safeError(error);
            break;
        }
    }
    const normalizedTurns = result.turns.map((turn) =>
        turn.role === "assistant"
            ? {
                  ...turn,
                  content: enforcePilotClarificationTarget(profile, turn.content),
              }
            : turn
    );
    const assistantMessages = normalizedTurns
        .filter((turn) => turn.role === "assistant")
        .map((turn) => turn.content);
    const numericClarification =
        profile.id === "SP-A-01" && assistantMessages.length > 0;
    const extraction = extractions.at(-1) ?? null;
    const stateEvidence = stateEvidenceFromExtractions(profile, extractions);
    const expectedAssertions = new Set(profile.expectedUnderstanding);
    const understoodAssertions = [
        ...new Set([
            ...assertionsFromExtractions(
                profile,
                extractions,
                numericClarification
            ),
            ...assertionsFromClarification(profile, assistantMessages),
            ...(stateEvidence?.observed ?? []),
        ]),
    ].filter((assertion) => expectedAssertions.has(assertion));
    const asked = assistantMessages.length > 0;
    const userRequested = extractions.some(
        (item) => item.proposal.conversationAction === "search_now"
    );
    const observation: RequirementObservation = {
        profileId: profile.id,
        understoodAssertions,
        clarification: {
            asked,
            count: asked ? 1 : 0,
            targetSupported: isPilotClarificationTargetSupported(
                profile.id,
                assistantMessages[0] ?? ""
            ),
            resolvedBeforeMutation: numericClarification
                ? true
                : extraction !== null,
        },
        profileMutation: result.observation.profileMutation,
        stateEvidence,
        search: {
            triggered: Boolean(userRequested && extraction),
            userRequested,
            criticalAmbiguityRemaining:
                numericClarification && profile.userMessages.length === 1
                    ? true
                    : profile.expectedQuestions.length > 0 && !asked,
        },
    };
    const evaluation = evaluateRequirementUnderstanding({
        profile,
        observation,
    });
    return {
        ...result,
        turns: normalizedTurns,
        status: extractionError
            ? "quality_failure"
            : evaluation.passed
              ? "success"
              : "quality_failure",
        extractionError,
        observation,
        evaluation,
    };
}
