import type { Pool } from "pg";
import { buildBusinessEvidenceMap, type BusinessEvidenceItem } from "./business-evidence.ts";

export type BusinessDashboardMetrics = {
    period: { from: string; to: string };
    evidence: Record<string, number>;
    funnel: {
        recommendations: number;
        interestedVehicles: number;
        bookingAttempts: number;
        confirmedBookings: number;
        cancelledBookings: number;
    };
    rates: {
        customerBookingIntentRate: number | null;
        eligibleVehicleBookingRate: number | null;
        interestPerRecommendation: number | null;
        bookingPerInterest: number | null;
        cancellationPerBooking: number | null;
    };
    price: {
        interestedAverage: number | null;
        bookedAverage: number | null;
    };
    opportunity: {
        unavailableInterest: number;
        potentialBookingValue: number | null;
        verifiedSaleValue: number | null;
        recordedCost: number | null;
    };
    inventory: {
        snapshots: number;
        available: number;
        unavailable: number;
    };
    limitations: string[];
    provenance: {
        metric: string;
        formula: string;
        denominator: string;
        source: string[];
        evidenceType: string[];
    }[];
    evidenceReadiness: BusinessEvidenceItem[];
};

function ratio(numerator: number, denominator: number): number | null {
    return denominator === 0 ? null : numerator / denominator;
}

export async function getBusinessDashboardMetrics(
    pool: Pick<Pool, "query">,
    params: { from: Date; to: Date },
): Promise<BusinessDashboardMetrics> {
    const result = await pool.query<{
        event_type: string;
        evidence_type: string;
        event_count: string;
        vehicle_count: string;
        average_price: string | null;
    }>(
        `
        SELECT
            event_type,
            evidence_type,
            COUNT(*)::text AS event_count,
            COUNT(DISTINCT vehicle_id)::text AS vehicle_count,
            AVG(listed_price)::text AS average_price
        FROM public.business_dashboard_events
        WHERE occurred_at >= $1
          AND occurred_at < $2
        GROUP BY event_type, evidence_type
        `,
        [params.from.toISOString(), params.to.toISOString()],
    );
    const [opportunityResult, inventoryResult] = await Promise.all([
        pool.query<{
            unavailable_interest: string;
            total_booking_intent: string;
            booking_intent_sessions: string;
            booking_intent_vehicles: string;
            eligible_presented_sessions: string;
            eligible_presented_vehicles: string;
            potential_booking_value: string | null;
            verified_sale_value: string | null;
            recorded_cost: string | null;
        }>(
            `
            SELECT
              (SELECT COUNT(*) FROM public.business_dashboard_events
               WHERE event_type = 'booking_unavailable'
                 AND occurred_at >= $1 AND occurred_at < $2)::text AS unavailable_interest,
              (SELECT COUNT(*) FROM (
                 SELECT DISTINCT ON (session_id, vehicle_id, cycle_id) id
                 FROM public.business_dashboard_events
                 WHERE event_type = 'booking_confirmed'
                   AND occurred_at >= $1 AND occurred_at < $2
                 ORDER BY session_id, vehicle_id, cycle_id, occurred_at, id
               ) AS unique_booking_intents)::text AS total_booking_intent,
              (SELECT COUNT(DISTINCT session_id) FROM (
                 SELECT DISTINCT ON (session_id, vehicle_id, cycle_id) session_id
                 FROM public.business_dashboard_events
                 WHERE event_type = 'booking_confirmed'
                   AND occurred_at >= $1 AND occurred_at < $2
                 ORDER BY session_id, vehicle_id, cycle_id, occurred_at, id
               ) AS unique_booking_sessions)::text AS booking_intent_sessions,
              (SELECT COUNT(DISTINCT vehicle_id) FROM (
                 SELECT DISTINCT ON (session_id, vehicle_id, cycle_id) vehicle_id
                 FROM public.business_dashboard_events
                 WHERE event_type = 'booking_confirmed'
                   AND occurred_at >= $1 AND occurred_at < $2
                 ORDER BY session_id, vehicle_id, cycle_id, occurred_at, id
               ) AS unique_booking_vehicles)::text AS booking_intent_vehicles,
              (SELECT COUNT(DISTINCT session_id) FROM public.business_dashboard_events
               WHERE event_type = 'recommendation_presented'
                 AND (sale_status_id IS NULL OR sale_status_id <= 3)
                 AND metadata ? 'rank'
                 AND occurred_at >= $1 AND occurred_at < $2)::text AS eligible_presented_sessions,
              (SELECT COUNT(DISTINCT vehicle_id) FROM public.business_dashboard_events
               WHERE event_type = 'recommendation_presented'
                 AND (sale_status_id IS NULL OR sale_status_id <= 3)
                 AND metadata ? 'rank'
                 AND occurred_at >= $1 AND occurred_at < $2)::text AS eligible_presented_vehicles,
              (SELECT SUM(listed_price) FROM (
                 SELECT DISTINCT ON (session_id, vehicle_id, cycle_id) listed_price
                 FROM public.business_dashboard_events
                 WHERE event_type = 'booking_confirmed'
                   AND listed_price IS NOT NULL
                   AND occurred_at >= $1 AND occurred_at < $2
                 ORDER BY session_id, vehicle_id, cycle_id, occurred_at, id
               ) AS unique_booking_values)::text AS potential_booking_value,
              (SELECT SUM(sale_price) FROM public.business_sale_outcomes
               WHERE outcome_type = 'vehicle_sold'
                 AND evidence_type = 'verified'
                 AND outcome_at >= $1 AND outcome_at < $2)::text AS verified_sale_value,
              (SELECT SUM(amount) FROM public.business_cost_records
               WHERE occurred_at >= $1 AND occurred_at < $2)::text AS recorded_cost
            `,
            [params.from.toISOString(), params.to.toISOString()],
        ),
        pool.query<{
            snapshots: string;
            available: string;
            unavailable: string;
        }>(
            `
            SELECT
              COUNT(*)::text AS snapshots,
              COUNT(*) FILTER (WHERE available_for_booking)::text AS available,
              COUNT(*) FILTER (WHERE NOT available_for_booking)::text AS unavailable
            FROM public.business_inventory_snapshots
            WHERE captured_at >= $1 AND captured_at < $2
            `,
            [params.from.toISOString(), params.to.toISOString()],
        ),
    ]);
    const opportunity = opportunityResult.rows[0];
    const inventory = inventoryResult.rows[0];

    const eventCount = (eventType: string): number =>
        result.rows
            .filter((row) => row.event_type === eventType)
            .reduce((sum, row) => sum + Number(row.event_count), 0);

    const vehicleCount = (eventType: string): number =>
        result.rows
            .filter((row) => row.event_type === eventType)
            .reduce((sum, row) => sum + Number(row.vehicle_count), 0);

    const averagePrice = (eventType: string): number | null => {
        const rows = result.rows.filter((row) => row.event_type === eventType);
        const priced = rows.filter((row) => row.average_price !== null);
        if (priced.length === 0) return null;
        const weightedTotal = priced.reduce(
            (sum, row) => sum + Number(row.average_price) * Number(row.event_count),
            0,
        );
        const total = priced.reduce((sum, row) => sum + Number(row.event_count), 0);
        return total === 0 ? null : weightedTotal / total;
    };

    const recommendations = eventCount("recommendation_presented");
    const interestedVehicles = vehicleCount("vehicle_interested");
    const bookingAttempts = eventCount("booking_attempted");
    const confirmedBookings = Number(opportunity?.total_booking_intent ?? 0);
    const bookingIntentSessions = Number(opportunity?.booking_intent_sessions ?? 0);
    const bookingIntentVehicles = Number(opportunity?.booking_intent_vehicles ?? 0);
    const eligiblePresentedSessions = Number(opportunity?.eligible_presented_sessions ?? 0);
    const eligiblePresentedVehicles = Number(opportunity?.eligible_presented_vehicles ?? 0);
    const cancelledBookings = eventCount("booking_cancelled");

    const evidence = result.rows.reduce<Record<string, number>>((counts, row) => {
        counts[row.evidence_type] = (counts[row.evidence_type] ?? 0) + Number(row.event_count);
        return counts;
    }, {});
    const hasEvents = result.rows.length > 0;
    const hasPrice = result.rows.some((row) => row.average_price !== null);
    const hasVerifiedSale = opportunity?.verified_sale_value !== null && opportunity?.verified_sale_value !== undefined;
    const hasCost = opportunity?.recorded_cost !== null && opportunity?.recorded_cost !== undefined;

    return {
        period: { from: params.from.toISOString(), to: params.to.toISOString() },
        evidence,
        funnel: {
            recommendations,
            interestedVehicles,
            bookingAttempts,
            confirmedBookings,
            cancelledBookings,
        },
        rates: {
            customerBookingIntentRate: ratio(bookingIntentSessions, eligiblePresentedSessions),
            eligibleVehicleBookingRate: ratio(bookingIntentVehicles, eligiblePresentedVehicles),
            interestPerRecommendation: ratio(interestedVehicles, recommendations),
            bookingPerInterest: ratio(confirmedBookings, interestedVehicles),
            cancellationPerBooking: ratio(cancelledBookings, confirmedBookings),
        },
        price: {
            interestedAverage: averagePrice("vehicle_interested"),
            bookedAverage: averagePrice("booking_confirmed"),
        },
        opportunity: {
            unavailableInterest: Number(opportunity?.unavailable_interest ?? 0),
            potentialBookingValue: opportunity?.potential_booking_value
                ? Number(opportunity.potential_booking_value)
                : null,
            verifiedSaleValue: opportunity?.verified_sale_value
                ? Number(opportunity.verified_sale_value)
                : null,
            recordedCost: opportunity?.recorded_cost
                ? Number(opportunity.recorded_cost)
                : null,
        },
        inventory: {
            snapshots: Number(inventory?.snapshots ?? 0),
            available: Number(inventory?.available ?? 0),
            unavailable: Number(inventory?.unavailable ?? 0),
        },
        limitations: [
            "ตัวเลขนี้นับจาก business_dashboard_events เท่านั้น",
            "Potential Booking Value ไม่ใช่รายได้หรือกำไร",
            "Verified Sale Value ไม่ใช่ยอดขายที่เกิดจากระบบโดยตรง",
            "ยังไม่มี human baseline และ ROI ที่พิสูจน์ได้",
        ],
        provenance: [
            { metric: "interestPerRecommendation", formula: "distinct interested vehicles / recommendation events", denominator: "recommendation events", source: ["business_dashboard_events"], evidenceType: Object.keys(evidence) },
            { metric: "bookingPerInterest", formula: "unique booking intents / distinct interested vehicles", denominator: "distinct interested vehicles", source: ["business_dashboard_events"], evidenceType: Object.keys(evidence) },
            { metric: "totalBookingIntent", formula: "unique booking intents by session + vehicle + cycle", denominator: "session + vehicle + cycle", source: ["business_dashboard_events"], evidenceType: Object.keys(evidence) },
            { metric: "customerBookingIntentRate", formula: "sessions with at least one booking intent / sessions with eligible vehicles presented", denominator: "eligible-presented sessions", source: ["business_dashboard_events"], evidenceType: Object.keys(evidence) },
            { metric: "eligibleVehicleBookingRate", formula: "unique vehicles with booking intent / unique eligible vehicles presented", denominator: "eligible presented vehicles", source: ["business_dashboard_events"], evidenceType: Object.keys(evidence) },
            { metric: "potentialBookingValue", formula: "sum(listed_price) for unique booking intents", denominator: "unique booking intents with price", source: ["business_dashboard_events"], evidenceType: Object.keys(evidence) },
            { metric: "verifiedSaleValue", formula: "sum(sale_price) for verified vehicle_sold outcomes", denominator: "verified vehicle_sold outcomes", source: ["business_sale_outcomes"], evidenceType: ["verified"] },
            { metric: "recordedCost", formula: "sum(amount) for cost records in period", denominator: "cost records with amount", source: ["business_cost_records"], evidenceType: ["live", "historical", "simulated", "verified"] },
        ],
        evidenceReadiness: buildBusinessEvidenceMap({
            hasEvents,
            hasPrice,
            hasVerifiedSale,
            hasCost,
            hasBaseline: false,
        }),
    };
}
