import type { Pool } from "pg";

import {
    adaptRecommendationProfile,
    type AdvisorReport,
} from "../../../schema/recommendation-profile.schema.ts";

export async function saveAdvisorReport(params: {
    pool: Pool;
    sessionId: string;
    userId: string;
    report: AdvisorReport;
    operation: "analyze" | "retry" | "add_specialist";
}): Promise<AdvisorReport> {
    const client = await params.pool.connect();
    try {
        await client.query("BEGIN");
        const result = await client.query<{
            current_profile: unknown;
            last_extracted_profile: unknown;
        }>(
            `
            SELECT rp.current_profile, rp.last_extracted_profile
            FROM chat_recommendation_profiles rp
            JOIN chat_sessions cs ON cs.id = rp.session_id
            WHERE rp.session_id = $1::uuid
              AND cs.user_id = $2::uuid
            FOR UPDATE OF rp
            `,
            [params.sessionId, params.userId]
        );
        const row = result.rows[0];
        if (!row) throw new Error("advisor profile not found");

        const current = adaptRecommendationProfile(row.current_profile);
        const existingIndex = current.advisorReports.findIndex(
            (item) => item.reportId === params.report.reportId
        );
        if (params.operation !== "analyze" && existingIndex < 0) {
            throw new Error("advisor report not found");
        }
        const advisorReports = [...current.advisorReports];
        if (existingIndex >= 0) {
            advisorReports[existingIndex] = params.report;
        } else {
            advisorReports.push(params.report);
        }
        const updated = { ...current, advisorReports };
        await client.query(
            `
            UPDATE chat_recommendation_profiles
            SET current_profile = $2::jsonb,
                updated_at = NOW()
            WHERE session_id = $1::uuid
            `,
            [params.sessionId, JSON.stringify(updated)]
        );
        await client.query("COMMIT");
        return params.report;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
