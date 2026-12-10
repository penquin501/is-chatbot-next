export type EvidenceReadiness = "supported" | "insufficient" | "not_applicable";

export type BusinessEvidenceItem = {
    id: string;
    question: string;
    status: EvidenceReadiness;
    allowedClaim: string;
    missingEvidence: string[];
    source: string[];
};

export function buildBusinessEvidenceMap(params: {
    hasEvents: boolean;
    hasPrice: boolean;
    hasVerifiedSale: boolean;
    hasCost: boolean;
    hasBaseline: boolean;
}): BusinessEvidenceItem[] {
    const status = (ready: boolean): EvidenceReadiness =>
        ready ? "supported" : "insufficient";

    return [
        {
            id: "customer-demand",
            question: "ลูกค้าสนใจรถรุ่น/รถคันใด",
            status: status(params.hasEvents),
            allowedClaim: "รายงาน demand signal จาก event ที่บันทึก",
            missingEvidence: params.hasEvents ? [] : ["customer interest events"],
            source: ["business_dashboard_events"],
        },
        {
            id: "price-signal",
            question: "ราคามีความสัมพันธ์กับความสนใจหรือไม่",
            status: status(params.hasEvents && params.hasPrice),
            allowedClaim: "แสดง price signal ในช่วงข้อมูลที่มี ไม่สรุป causal effect",
            missingEvidence: [
                ...(!params.hasEvents ? ["customer interest events"] : []),
                ...(!params.hasPrice ? ["price evidence"] : []),
            ],
            source: ["business_dashboard_events", "business_inventory_snapshots"],
        },
        {
            id: "sale-outcome",
            question: "Booking เชื่อมโยงกับการขายจริงหรือไม่",
            status: status(params.hasVerifiedSale),
            allowedClaim: params.hasVerifiedSale
                ? "รายงาน verified vehicle sale ตามหลักฐานที่มี"
                : "ยังสรุปความสัมพันธ์กับการขายจริงไม่ได้",
            missingEvidence: params.hasVerifiedSale ? [] : ["verified sale linkage"],
            source: ["business_sale_outcomes"],
        },
        {
            id: "investment-value",
            question: "ระบบคุ้มค่าต่อการลงทุนหรือไม่",
            status: status(params.hasCost && params.hasBaseline),
            allowedClaim: "ประเมิน cost และ decision-support readiness ได้ แต่ยังไม่ claim ROI",
            missingEvidence: [
                ...(!params.hasCost ? ["verified system cost"] : []),
                ...(!params.hasBaseline ? ["human/process baseline"] : []),
            ],
            source: ["business_cost_records", "business_baselines"],
        },
    ];
}
