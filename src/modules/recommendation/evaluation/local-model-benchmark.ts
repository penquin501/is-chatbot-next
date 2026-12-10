import {
    LOCAL_MODEL_BENCHMARK_CASES,
    type LocalModelBenchmarkCase,
} from "./local-model-benchmark-cases.ts";

export type BenchmarkDefinitionIssue = {
    caseId: string;
    message: string;
};

const CASE_ID_PATTERN = /^LM-(PROFILE|INTENT|REPLY|ADVISOR)-\d{3}$/;

export function validateBenchmarkDefinitions(
    cases: LocalModelBenchmarkCase[] = LOCAL_MODEL_BENCHMARK_CASES
): BenchmarkDefinitionIssue[] {
    const issues: BenchmarkDefinitionIssue[] = [];
    const ids = new Set<string>();

    for (const benchmarkCase of cases) {
        if (!CASE_ID_PATTERN.test(benchmarkCase.id)) {
            issues.push({
                caseId: benchmarkCase.id,
                message: "case ID does not follow the benchmark convention",
            });
        }
        if (ids.has(benchmarkCase.id)) {
            issues.push({
                caseId: benchmarkCase.id,
                message: "case ID is duplicated",
            });
        }
        ids.add(benchmarkCase.id);

        if (!benchmarkCase.title.trim()) {
            issues.push({
                caseId: benchmarkCase.id,
                message: "title is empty",
            });
        }
        if (!benchmarkCase.input.userMessage.trim()) {
            issues.push({
                caseId: benchmarkCase.id,
                message: "user message is empty",
            });
        }
        if (
            benchmarkCase.expected.evidenceMustComeFromUserMessage &&
            benchmarkCase.expected.outputFormat !== "json"
        ) {
            issues.push({
                caseId: benchmarkCase.id,
                message: "evidence checks require JSON output",
            });
        }
        if (
            benchmarkCase.expected.outputFormat === "label" &&
            !benchmarkCase.expected.intent
        ) {
            issues.push({
                caseId: benchmarkCase.id,
                message: "label output requires an expected intent",
            });
        }
        if (
            benchmarkCase.expected.maxQuestions !== undefined &&
            benchmarkCase.expected.maxQuestions < 0
        ) {
            issues.push({
                caseId: benchmarkCase.id,
                message: "maxQuestions cannot be negative",
            });
        }
    }

    return issues;
}

export function summarizeBenchmarkDefinitions(
    cases: LocalModelBenchmarkCase[] = LOCAL_MODEL_BENCHMARK_CASES
): Record<string, number> {
    return cases.reduce<Record<string, number>>(
        (summary, benchmarkCase) => {
            summary.total += 1;
            summary[benchmarkCase.task] =
                (summary[benchmarkCase.task] ?? 0) + 1;
            return summary;
        },
        {
            total: 0,
            profile_extraction: 0,
            intent: 0,
            sales_reply: 0,
            advisor: 0,
        }
    );
}
