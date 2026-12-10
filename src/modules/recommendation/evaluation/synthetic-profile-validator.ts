import {
    syntheticProfileDatasetSchema,
    type SyntheticProfileDataset,
    type SyntheticProfileGroup,
} from "./synthetic-profile.schema.ts";

const EXPECTED_GROUP_COUNTS: Record<SyntheticProfileGroup, number> = {
    simple: 6,
    complex: 6,
    ambiguous: 4,
    changing: 4,
    returning: 4,
};

const GROUP_PREFIX: Record<SyntheticProfileGroup, string> = {
    simple: "SP-S-",
    complex: "SP-C-",
    ambiguous: "SP-A-",
    changing: "SP-H-",
    returning: "SP-R-",
};

const PII_PATTERNS = [
    { label: "email", pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i },
    { label: "Thai phone", pattern: /(?:^|\D)0\d{8,9}(?:\D|$)/ },
    { label: "Thai national ID", pattern: /(?:^|\D)\d{13}(?:\D|$)/ },
];

export type SyntheticProfileValidationReport = {
    schemaVersion: "synthetic-profile-validation-v1";
    datasetVersion: string;
    generatedAt: string;
    valid: boolean;
    profileCount: number;
    groupCounts: Record<SyntheticProfileGroup, number>;
    uniqueIdCount: number;
    provenanceCounts: { synthetic: number };
    issues: string[];
    limitation: string;
};

function profileText(profile: SyntheticProfileDataset["profiles"][number]) {
    return JSON.stringify(profile);
}

export function validateSyntheticProfileDataset(
    input: unknown,
    generatedAt = new Date().toISOString()
): SyntheticProfileValidationReport {
    const parsed = syntheticProfileDatasetSchema.safeParse(input);
    if (!parsed.success) {
        return {
            schemaVersion: "synthetic-profile-validation-v1",
            datasetVersion: "invalid",
            generatedAt,
            valid: false,
            profileCount: 0,
            groupCounts: {
                simple: 0,
                complex: 0,
                ambiguous: 0,
                changing: 0,
                returning: 0,
            },
            uniqueIdCount: 0,
            provenanceCounts: { synthetic: 0 },
            issues: parsed.error.issues.map(
                (issue) => `${issue.path.join(".")}: ${issue.message}`
            ),
            limitation: "Dataset failed schema validation.",
        };
    }

    const dataset = parsed.data;
    const issues: string[] = [];
    const ids = new Set<string>();
    const groupCounts = {
        simple: 0,
        complex: 0,
        ambiguous: 0,
        changing: 0,
        returning: 0,
    };

    for (const item of dataset.profiles) {
        if (ids.has(item.id)) issues.push(`duplicate id: ${item.id}`);
        ids.add(item.id);
        groupCounts[item.group] += 1;
        if (!item.id.startsWith(GROUP_PREFIX[item.group])) {
            issues.push(`${item.id}: id prefix does not match ${item.group}`);
        }
        const text = profileText(item);
        for (const pii of PII_PATTERNS) {
            if (pii.pattern.test(text)) {
                issues.push(`${item.id}: possible ${pii.label}`);
            }
        }
    }

    for (const [group, expected] of Object.entries(EXPECTED_GROUP_COUNTS)) {
        const actual = groupCounts[group as SyntheticProfileGroup];
        if (actual !== expected) {
            issues.push(`${group}: expected ${expected}, received ${actual}`);
        }
    }

    return {
        schemaVersion: "synthetic-profile-validation-v1",
        datasetVersion: dataset.datasetVersion,
        generatedAt,
        valid: issues.length === 0,
        profileCount: dataset.profiles.length,
        groupCounts,
        uniqueIdCount: ids.size,
        provenanceCounts: { synthetic: dataset.profiles.length },
        issues,
        limitation: dataset.limitation,
    };
}
