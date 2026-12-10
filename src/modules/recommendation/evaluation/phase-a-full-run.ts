import { readFile } from "node:fs/promises";

import { SYNTHETIC_PROFILE_DATASET } from "./synthetic-profiles.ts";
import {
    PHASE_A_PILOT_CONDITIONS,
    type PhaseAPilotCondition,
    type PhaseAPilotRunResult,
} from "./phase-a-pilot.ts";

export const PHASE_A_EXPERIMENT_ID = "wp5-a-model-comparison-v1";
export const PHASE_A_PROTOCOL_VERSION = "wp5-protocol-v3";
export const PHASE_A_HARD_LIMIT_THB = 800;
export const PHASE_A_MAX_OUTPUT_TOKENS = 4000;
export const PHASE_A_BATCH_SIZE = 8;

export type PhaseAScheduledRun = {
    batch: 1 | 2 | 3;
    order: number;
    profileId: string;
    condition: PhaseAPilotCondition;
    checkpointFile: string;
};

export function buildPhaseASchedule(): PhaseAScheduledRun[] {
    const profiles = SYNTHETIC_PROFILE_DATASET.profiles.map(
        (profile) => profile.id
    );
    return profiles.flatMap((profileId, profileIndex) => {
        const batch = (Math.floor(profileIndex / PHASE_A_BATCH_SIZE) +
            1) as 1 | 2 | 3;
        return PHASE_A_PILOT_CONDITIONS.map((_, offset) => {
            const condition =
                PHASE_A_PILOT_CONDITIONS[
                    (profileIndex + offset) %
                        PHASE_A_PILOT_CONDITIONS.length
                ];
            return {
                batch,
                order:
                    profileIndex * PHASE_A_PILOT_CONDITIONS.length +
                    offset +
                    1,
                profileId,
                condition,
                checkpointFile: `${condition.id}__${profileId}.json`,
            };
        });
    });
}

export function phaseABatchFromEnvironment(
    value = process.env.WP5_PHASE_A_BATCH
): 1 | 2 | 3 | "all" {
    if (!value || value === "all") return "all";
    const parsed = Number(value);
    if (parsed === 1 || parsed === 2 || parsed === 3) return parsed;
    throw new Error("WP5_PHASE_A_BATCH must be 1, 2, 3 or all");
}

export async function readPhaseACheckpoint(
    filePath: string
): Promise<PhaseAPilotRunResult | null> {
    try {
        const result = JSON.parse(
            await readFile(filePath, "utf8")
        ) as PhaseAPilotRunResult;
        if (
            result?.schemaVersion !== "wp5-a-pilot-run-v1" ||
            typeof result.profileId !== "string" ||
            typeof result.conditionId !== "string"
        ) {
            throw new Error(`Invalid Phase A checkpoint: ${filePath}`);
        }
        return result;
    } catch (error) {
        if (
            error &&
            typeof error === "object" &&
            "code" in error &&
            error.code === "ENOENT"
        ) {
            return null;
        }
        throw error;
    }
}
