import type { QueryResultRow } from "pg";

type Queryable = { query<T extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]): Promise<{ rows: T[] }> };

export async function recordRuntimeEvidence(database: Queryable, params: {
    environment: "local" | "cloud";
    appVersion: string;
    commitSha: string;
    schemaVersion: string;
    checkName: string;
    status: "passed" | "failed" | "blocked";
    details: unknown;
}): Promise<void> {
    await database.query(
        `INSERT INTO public.research_runtime_evidence
          (environment, app_version, commit_sha, schema_version, check_name, status, details)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
        [params.environment, params.appVersion, params.commitSha, params.schemaVersion, params.checkName, params.status, JSON.stringify(params.details)],
    );
}
