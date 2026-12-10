import type { AdvisorReport } from "../../schema/recommendation-profile.schema.ts";

export type AdvisorTimelineMessage = {
    id: string;
    role: string;
    createdAt?: string;
};

function timestamp(value?: string): number | null {
    if (!value) return null;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
}

export function sortAdvisorReports(
    reports: AdvisorReport[]
): AdvisorReport[] {
    return reports
        .map((report, index) => ({ report, index }))
        .sort((left, right) => {
            const leftTime = timestamp(left.report.createdAt);
            const rightTime = timestamp(right.report.createdAt);
            if (leftTime === null && rightTime === null) {
                return left.index - right.index;
            }
            if (leftTime === null) return 1;
            if (rightTime === null) return -1;
            return leftTime - rightTime || left.index - right.index;
        })
        .map(({ report }) => report);
}

export function groupAdvisorReportsByMessage(params: {
    reports: AdvisorReport[];
    messages: AdvisorTimelineMessage[];
}): {
    byMessageId: Map<string, AdvisorReport[]>;
    unanchored: AdvisorReport[];
} {
    const byMessageId = new Map<string, AdvisorReport[]>();
    const unanchored: AdvisorReport[] = [];
    const messageTimes = params.messages.map((message) =>
        timestamp(message.createdAt)
    );

    for (const report of sortAdvisorReports(params.reports)) {
        const reportTime = timestamp(report.createdAt);
        if (reportTime === null) {
            unanchored.push(report);
            continue;
        }

        let anchorIndex = -1;
        for (let index = 0; index < params.messages.length; index += 1) {
            const messageTime = messageTimes[index];
            if (messageTime !== null && messageTime <= reportTime) {
                anchorIndex = index;
            }
        }
        if (anchorIndex < 0) {
            unanchored.push(report);
            continue;
        }

        const anchor = params.messages[anchorIndex];
        const next = params.messages[anchorIndex + 1];
        if (
            anchor.role === "user" &&
            next?.role === "assistant"
        ) {
            anchorIndex += 1;
        }
        const messageId = params.messages[anchorIndex].id;
        const existing = byMessageId.get(messageId) ?? [];
        existing.push(report);
        byMessageId.set(messageId, existing);
    }

    return { byMessageId, unanchored };
}
