import { z } from "zod";

export const syntheticProfileGroupSchema = z.enum([
    "simple",
    "complex",
    "ambiguous",
    "changing",
    "returning",
]);

const nonEmptyList = z.array(z.string().trim().min(1)).min(1);

export const syntheticProfileSchema = z
    .object({
        id: z.string().regex(/^SP-(S|C|A|H|R)-\d{2}$/),
        group: syntheticProfileGroupSchema,
        title: z.string().trim().min(1),
        purpose: z.string().trim().min(1),
        context: z.string().trim().min(1),
        lifestyle: nonEmptyList,
        priorities: nonEmptyList,
        conversationStyle: z.string().trim().min(1),
        userMessages: z.array(z.string().trim().min(1)).min(1),
        disclosureRules: z
            .object({
                initial: nonEmptyList,
                later: z.array(z.string().trim().min(1)),
            })
            .strict(),
        expectedUnderstanding: nonEmptyList,
        expectedQuestions: z.array(z.string().trim().min(1)).max(2),
        forbiddenAssumptions: nonEmptyList,
        successCriteria: nonEmptyList,
        provenance: z.literal("synthetic"),
    })
    .strict();

export const syntheticProfileDatasetSchema = z
    .object({
        schemaVersion: z.literal("synthetic-profile-dataset-v1"),
        datasetVersion: z.string().regex(/^wp5-synthetic-\d{4}-\d{2}-\d{2}-v\d+$/),
        createdAt: z.string().datetime(),
        limitation: z.string().trim().min(1),
        profiles: z.array(syntheticProfileSchema).length(24),
    })
    .strict();

export type SyntheticProfileGroup = z.infer<
    typeof syntheticProfileGroupSchema
>;
export type SyntheticProfile = z.infer<typeof syntheticProfileSchema>;
export type SyntheticProfileDataset = z.infer<
    typeof syntheticProfileDatasetSchema
>;
