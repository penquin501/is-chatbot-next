export type AdvisorSpecialistOperation =
    | "analyze"
    | "retry"
    | "add_specialist";

export function advisorSpecialistOperation(params: {
    reportId?: string;
    retry?: boolean;
}): AdvisorSpecialistOperation {
    if (params.retry) return "retry";
    return params.reportId ? "add_specialist" : "analyze";
}
