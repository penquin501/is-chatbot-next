import type { RoleEvaluationCheckpoint } from "./role-evaluation-manifest.ts";
import type { buildRoleEvaluationPilotManifest } from "./role-evaluation-manifest.ts";
import type { buildRoleEvaluationPreflight } from "./role-evaluation-preflight.ts";

export const ROLE_EVALUATION_EXECUTION_GATE_VERSION =
    "role-evaluation-execution-gate-v1" as const;

type PilotManifest = ReturnType<typeof buildRoleEvaluationPilotManifest>;
type PreflightReport = ReturnType<typeof buildRoleEvaluationPreflight>;

export type EvaluationResultStatus =
    | "completed"
    | "technical_failure"
    | "quality_failure";

export function classifyEvaluationResult(input: {
    technicalError?: unknown;
    deterministicPassed?: boolean;
    rubricPassed?: boolean;
}): EvaluationResultStatus {
    if (input.technicalError !== undefined && input.technicalError !== null) {
        return "technical_failure";
    }
    if (input.deterministicPassed === false || input.rubricPassed === false) {
        return "quality_failure";
    }
    return "completed";
}

function gateBlockers(
    preflight: PreflightReport,
    manifest: PilotManifest
): string[] {
    const blockers: string[] = [];
    if (preflight.providerCalls !== 0 || manifest.providerCalls !== 0) {
        blockers.push("preflight_must_not_call_provider");
    }
    if (manifest.budgetStatus !== "within_budget") {
        blockers.push(`budget_${manifest.budgetStatus}`);
    }
    if (manifest.unknownCostCalls > 0) blockers.push("unknown_cost_calls");
    for (const model of preflight.models) {
        if (model.status !== "ready") {
            blockers.push(`${model.candidateId}:${model.status}`);
        }
    }
    const manifestCandidates = new Set(
        manifest.calls.map((call) => call.candidateId)
    );
    const preflightCandidates = new Set(
        preflight.models.map((model) => model.candidateId)
    );
    if (
        manifestCandidates.size !== preflightCandidates.size ||
        [...manifestCandidates].some((id) => !preflightCandidates.has(id))
    ) {
        blockers.push("candidate_registry_mismatch");
    }
    return blockers;
}

export function buildRoleEvaluationExecutionDryRun(input: {
    preflight: PreflightReport;
    manifest: PilotManifest;
    checkpoints?: RoleEvaluationCheckpoint[];
}) {
    const checkpointByCallId = new Map(
        (input.checkpoints ?? []).map((checkpoint) => [
            checkpoint.callId,
            checkpoint.status,
        ])
    );
    if (checkpointByCallId.size !== (input.checkpoints ?? []).length) {
        throw new Error("Checkpoint call IDs must be unique");
    }
    const plannedIds = new Set(
        input.manifest.calls.map((call) => call.executionCallId)
    );
    for (const callId of checkpointByCallId.keys()) {
        if (!plannedIds.has(callId)) {
            throw new Error(`Unknown checkpoint call ID: ${callId}`);
        }
    }

    const blockers = gateBlockers(input.preflight, input.manifest);
    const schedule = input.manifest.calls.map((call, index) => ({
        order: index + 1,
        executionCallId: call.executionCallId,
        candidateId: call.candidateId,
        provider: call.provider,
        model: call.model,
        task: call.task,
        status: checkpointByCallId.get(call.executionCallId) ?? "pending",
    }));
    const terminalStatuses = new Set(["completed", "failed", "skipped"]);
    const resumableCallIds = schedule
        .filter((call) => !terminalStatuses.has(call.status))
        .map((call) => call.executionCallId);

    return {
        schemaVersion: ROLE_EVALUATION_EXECUTION_GATE_VERSION,
        mode: "dry_run" as const,
        providerCalls: 0 as const,
        authorized: blockers.length === 0,
        blockers,
        plannedCalls: schedule.length,
        terminalCheckpointCalls: schedule.length - resumableCallIds.length,
        resumableCalls: resumableCallIds.length,
        nextCallId: resumableCallIds[0] ?? null,
        schedule,
    };
}
