import { BOOKING_INTENT_RESULT } from "./booking-intent-result.ts";
import { PHASE_A_RESULT } from "./phase-a-result.ts";
import { PHASE_B_RESULT } from "./phase-b-result.ts";

export const PROJECT_EVIDENCE_REGISTRY_VERSION =
    "project-evidence-registry-v5";

export const EVIDENCE_LABELS = [
    "implemented",
    "tested",
    "experiment_result",
    "pending_limited",
] as const;

export type EvidenceLabel = (typeof EVIDENCE_LABELS)[number];
export type DeliveryStatus = "done" | "in_progress" | "blocked";

export type ProjectEvidenceItem = {
    id: string;
    label: EvidenceLabel;
    title: string;
    summary: string;
    metrics: Array<{ label: string; value: string }>;
    references: string[];
};

export type ProjectEvidenceEntry = {
    id: `wp${number}`;
    sequence: number;
    title: string;
    purpose: string;
    status: DeliveryStatus;
    version: string;
    evidenceDate: string;
    detailRoute: string;
    capabilitySummary: string;
    evidence: ProjectEvidenceItem[];
    limitations: string[];
    relatedRoutes: Array<{ label: string; href: string }>;
};

const entries: ProjectEvidenceEntry[] = [
    {
        id: "wp1",
        sequence: 1,
        title: "Recommendation Foundation",
        purpose:
            "ทำให้ระบบเข้าใจความต้องการ ค้นหา กรอง จัดอันดับ และอธิบายรถได้อย่างตรวจสอบย้อนกลับได้",
        status: "done",
        version: "WP1A Final + WP1B",
        evidenceDate: "2026-07-27",
        detailRoute: "/evaluation/evidence/wp1",
        capabilitySummary:
            "Canonical profile, backend car search/filter/ranking, Sales AI guardrails, session ownership และ production-safe Car API configuration",
        evidence: [
            {
                id: "wp1-implementation",
                label: "implemented",
                title: "Production recommendation flow",
                summary:
                    "ข้อความผู้ใช้ถูกตีความเป็น profile เดียว ก่อนค้นหา กรอง must-have จัดอันดับ และสร้างคำอธิบายจากข้อมูลรถที่มี",
                metrics: [
                    { label: "งานย่อย", value: "WP1A-T01–T09" },
                    { label: "Correctness", value: "WP1B-T01–T04" },
                ],
                references: [
                    "src/app/api/chat_rec_profile",
                    "src/modules/recommendation",
                ],
            },
            {
                id: "wp1-testing",
                label: "tested",
                title: "Core flow and ownership verification",
                summary:
                    "ผ่าน focused regression, live Car API, authentication, refresh persistence และ middleware checks ตามแต่ละ task",
                metrics: [
                    { label: "Final flow", value: "155/155" },
                    { label: "Session ownership", value: "123/123" },
                ],
                references: [
                    "docs/PROJECT_TRACKER.md#WP1A-T09",
                    "docs/PROJECT_TRACKER.md#WP1B-T02",
                ],
            },
        ],
        limitations: [
            "Car Search ยังพึ่งพา Nest.js API ภายนอก",
            "Reference routes chat_01–chat_09 ถูกพักและไม่ใช่ production flow",
        ],
        relatedRoutes: [],
    },
    {
        id: "wp2",
        sequence: 2,
        title: "Interactive Decision Support",
        purpose:
            "ให้ผู้ใช้ทดลองเงื่อนไข เห็นเหตุผล เก็บรถที่สนใจ และจองโดยยังเป็นผู้ตัดสินใจ",
        status: "done",
        version: "WP2-T00–T04",
        evidenceDate: "2026-07-29",
        detailRoute: "/evaluation/evidence/wp2",
        capabilitySummary:
            "What-if, transparent recommendation cards, persisted timeline, session Wishlist และ multi-car booking/cancellation/rebooking",
        evidence: [
            {
                id: "wp2-implementation",
                label: "implemented",
                title: "Decision-support interaction",
                summary:
                    "รักษา profile หลักระหว่าง What-if, แสดงเหตุผลและข้อมูลที่ขาด พร้อมเก็บ Interest และ Booking events ตามลำดับเวลา",
                metrics: [
                    { label: "งานย่อย", value: "5" },
                    { label: "Booking state", value: "จอง/ยกเลิก/จองใหม่" },
                ],
                references: [
                    "src/modules/recommendation/temporary-scenario.ts",
                    "src/modules/recommendation/session-booking.ts",
                    "src/modules/recommendation/session-wishlist.ts",
                ],
            },
            {
                id: "wp2-testing",
                label: "tested",
                title: "PO live acceptance and regression",
                summary:
                    "PO ตรวจการคืนข้อมูลหลัง refresh, Wishlist personalization และการยกเลิก/จองรถคันเดิมใหม่แล้ว",
                metrics: [
                    { label: "Regression", value: "287/287" },
                    { label: "Booking focused", value: "7/7" },
                ],
                references: ["docs/PROJECT_TRACKER.md#WP2-T04"],
            },
        ],
        limitations: [
            "Booking เป็น reservation intent ภายใน session ไม่ใช่การจองกับผู้ขายจริง",
            "Interest และ Booking เป็นสัญญาณ personalization แต่ไม่ใช่หลักฐานการซื้อ",
        ],
        relatedRoutes: [{ label: "ทดลอง Recommendation Chat", href: "/chat" }],
    },
    {
        id: "wp3",
        sequence: 3,
        title: "Conditional Multi-Agent Advisor",
        purpose:
            "เรียกผู้เชี่ยวชาญเฉพาะเมื่อจำเป็นและรักษาความเห็นต่างโดยไม่ตัดสินใจแทนผู้ใช้",
        status: "done",
        version: "WP3-T01A–T03",
        evidenceDate: "2026-07-29",
        detailRoute: "/evaluation/evidence/wp3",
        capabilitySummary:
            "Single, Conditional Multi และ Full Multi พร้อมผู้เชี่ยวชาญ usage, mechanic, valuation และ document risk",
        evidence: [
            {
                id: "wp3-implementation",
                label: "implemented",
                title: "Grounded specialist advice",
                summary:
                    "ผู้เชี่ยวชาญใช้ candidate snapshot ที่แสดงจริง แยกข้อมูลจริง/การวิเคราะห์/ข้อมูลที่ต้องตรวจ และ persist รายงานตาม timestamp",
                metrics: [
                    { label: "Specialists", value: "4 ด้าน" },
                    { label: "Modes", value: "3 รูปแบบ" },
                ],
                references: [
                    "src/app/api/chat_rec_advisor",
                    "src/modules/recommendation/agents",
                ],
            },
            {
                id: "wp3-testing",
                label: "tested",
                title: "Routing and report verification",
                summary:
                    "PO ตรวจ one-domain และ four-domain flow รวมถึงลำดับการ์ดผู้เชี่ยวชาญและ refresh persistence",
                metrics: [{ label: "Regression", value: "224/224" }],
                references: ["docs/PROJECT_TRACKER.md#WP3-T03"],
            },
            {
                id: "wp3-experiment",
                label: "experiment_result",
                title: "Architecture comparison",
                summary:
                    `ผล ${PHASE_B_RESULT.completedConversations}/${PHASE_B_RESULT.plannedConversations} conversations แสดงว่า Conditional รักษาคุณภาพคำตอบ แต่แลกกับ specialist-selection control`,
                metrics: [
                    {
                        label: "ลด Model calls",
                        value: `${PHASE_B_RESULT.conditionalVsFull.modelCallReductionPercent}%`,
                    },
                    {
                        label: "ลดค่าใช้จ่าย",
                        value: `${PHASE_B_RESULT.conditionalVsFull.costReductionPercent.toFixed(1)}%`,
                    },
                ],
                references: [
                    PHASE_B_RESULT.schemaVersion,
                    "docs/WP5_PHASE_B_RESULT.md",
                ],
            },
        ],
        limitations: [
            "Conditional เลือกผู้เชี่ยวชาญเกินชุดที่ล็อกไว้ 4 กรณี",
            "ผล Architecture มาจาก synthetic profiles ไม่ใช่ผู้ใช้จริง",
        ],
        relatedRoutes: [
            {
                label: "ดูผล Architecture",
                href: "/evaluation/architecture-comparison",
            },
        ],
    },
    {
        id: "wp4",
        sequence: 4,
        title: "Model and Measurement Foundation",
        purpose:
            "แยกบทบาทโมเดลและเก็บต้นทุน เวลา และ token แบบตรวจสอบได้โดยไม่เก็บเนื้อหาสนทนา",
        status: "done",
        version: "WP4-T00–T02",
        evidenceDate: "2026-07-29",
        detailRoute: "/evaluation/evidence/wp4",
        capabilitySummary:
            "Provider-neutral model factory สำหรับ intent/profile/sales/advisor และ metadata-only model run metrics",
        evidence: [
            {
                id: "wp4-implementation",
                label: "implemented",
                title: "Role-based model routing and metrics",
                summary:
                    "รองรับ OpenAI/Ollama แบบ opt-in ต่อ role พร้อม Supabase metrics ที่ไม่เก็บ prompt หรือ response",
                metrics: [
                    { label: "Model roles", value: "4" },
                    { label: "Live smoke", value: "6 runs" },
                ],
                references: [
                    "src/modules/recommendation/chat-model-factory.ts",
                    "src/modules/recommendation/model-run-metrics.ts",
                ],
            },
            {
                id: "wp4-testing",
                label: "tested",
                title: "Local baseline and instrumentation",
                summary:
                    "Ollama live smoke ส่ง metrics ครบโดยไม่ทำให้ chat ล้มเมื่อ metrics failure",
                metrics: [
                    { label: "Regression", value: "250/250" },
                    { label: "Ollama smoke cost", value: "0 บาท" },
                ],
                references: ["docs/PROJECT_TRACKER.md#WP4-T02"],
            },
            {
                id: "wp4-limitation",
                label: "pending_limited",
                title: "Local model production readiness",
                summary:
                    "Qwen local เหมาะเป็น baseline ตามบทบาท แต่ยังไม่อนุมัติสำหรับ extraction หรือ customer-facing sales",
                metrics: [
                    { label: "Qwen 2.5", value: "10/20" },
                    { label: "Qwen3", value: "13/20" },
                ],
                references: ["docs/PROJECT_TRACKER.md#WP4-T00"],
            },
        ],
        limitations: [
            "Production ยังคง default model เดิมและไม่มี silent provider fallback",
            "Local baseline วัดบน M2 Pro 16 GB และไม่ใช่ข้อสรุปทั่วไปทุกเครื่อง",
        ],
        relatedRoutes: [],
    },
    {
        id: "wp5",
        sequence: 5,
        title: "Research Evaluation",
        purpose:
            "ประเมินความเข้าใจ requirement, model, architecture, personalization และ Simulated Booking Intent ด้วย protocol ที่ล็อกไว้",
        status: "done",
        version: "WP5-T01–T06",
        evidenceDate: "2026-07-30",
        detailRoute: "/evaluation/evidence/wp5",
        capabilitySummary:
            "Synthetic profiles 24 รายการ, evaluator หกมิติ, Experiments A/B/C และ Booking Intent Pilot",
        evidence: [
            {
                id: "wp5-dataset",
                label: "tested",
                title: "Versioned synthetic dataset and evaluator",
                summary:
                    "Dataset 24 profiles ผ่าน schema/PII validation และ evaluator รายงานหกมิติแยกกันโดยไม่มีคะแนนถ่วงน้ำหนักรวม",
                metrics: [
                    { label: "Profiles", value: "24" },
                    { label: "Evaluator dimensions", value: "6" },
                ],
                references: [
                    "wp5-synthetic-2026-07-29-v1",
                    "requirement-understanding-v1",
                ],
            },
            {
                id: "wp5-model-result",
                label: "experiment_result",
                title: "Model comparison",
                summary:
                    `Phase A รันครบ ${PHASE_A_RESULT.completedConversations}/${PHASE_A_RESULT.plannedConversations}; ผลผ่านเป็น evaluator gates ไม่ใช่คะแนนความชอบ`,
                metrics: [
                    {
                        label: "ผ่าน",
                        value: `${PHASE_A_RESULT.passedConversations}/${PHASE_A_RESULT.plannedConversations}`,
                    },
                    {
                        label: "ค่าใช้จ่าย",
                        value: `${PHASE_A_RESULT.totalCostThb.toFixed(2)} บาท`,
                    },
                ],
                references: [
                    PHASE_A_RESULT.schemaVersion,
                    "docs/WP5_PHASE_A_RESULT.md",
                ],
            },
            {
                id: "wp5-personalization-result",
                label: "experiment_result",
                title: "Personalization comparison",
                summary:
                    "Phase C ใช้ candidate exposure เดียวกันและพบ Active Requirement Recall เพิ่มจาก 0.8889 เป็น 1.0000 เมื่อใช้ Profile + Memory",
                metrics: [
                    { label: "Conversations", value: "24/24" },
                    { label: "Recall", value: "0.8889 / 0.9444 / 1.0000" },
                ],
                references: [
                    "wp5-phase-c-aggregate-v1",
                    "docs/WP5_PHASE_C_RESULT.md",
                ],
            },
            {
                id: "wp5-booking-result",
                label: "experiment_result",
                title: "Simulated Booking Intent",
                summary:
                    `Pilot ผ่าน policy ${BOOKING_INTENT_RESULT.policyCompliantConversations}/${BOOKING_INTENT_RESULT.completedConversations}; เป็นผลจำลองและไม่ใช่ยอดขายจริง`,
                metrics: [
                    {
                        label: "Conversations",
                        value: `${BOOKING_INTENT_RESULT.completedConversations}/18`,
                    },
                    {
                        label: "ค่าใช้จ่าย",
                        value: `${BOOKING_INTENT_RESULT.totalCostThb.toFixed(2)} บาท`,
                    },
                ],
                references: [
                    BOOKING_INTENT_RESULT.schemaVersion,
                    "docs/WP5_BOOKING_INTENT_PILOT.md",
                ],
            },
            {
                id: "wp5-actual-sale",
                label: "experiment_result",
                title: "Actual Sale outcome",
                summary:
                    "Simulated Vehicle Sale Outcome เชื่อม A/B เป็น sold หลัง evidence, C เป็น unsold control และ D เป็น not-found control; carId พิสูจน์ได้เพียง Vehicle Sale Outcome ไม่ใช่ Verified User Purchase",
                metrics: [
                    { label: "Real exposure", value: "22/24 profiles" },
                    { label: "Outcome", value: "A/B sold" },
                    { label: "Controls", value: "C unsold · D not found" },
                    { label: "Event evidence", value: "6 events" },
                ],
                references: [
                    "wp5-actual-sale-baseline-result-v1",
                    "wp5-actual-sale-event-evidence-v1",
                    "wp5-simulated-vehicle-sale-outcome-v1",
                    "docs/SALE_SIMULATION_PLAN.md",
                ],
            },
        ],
        limitations: [
            "ผลทั้งหมดใช้ synthetic profiles และไม่มีผู้เข้าร่วมจริง",
            "Booking Intent ไม่ใช่ seller booking, purchase หรือ sales uplift",
            "Verified User Purchase รอ Sales API และ cross-system identifier",
        ],
        relatedRoutes: [
            { label: "Synthetic Profiles", href: "/evaluation/profiles" },
            {
                label: "Requirement Understanding",
                href: "/evaluation/requirement-understanding",
            },
            {
                label: "Architecture Comparison",
                href: "/evaluation/architecture-comparison",
            },
            {
                label: "Simulated Booking Intent",
                href: "/evaluation/booking-intent",
            },
            {
                label: "Actual Sale Baseline",
                href: "/evaluation/actual-sale",
            },
        ],
    },
    {
        id: "wp6",
        sequence: 6,
        title: "Demo and Defense",
        purpose:
            "รวบรวมหลักฐาน เตรียมเส้นทางสาธิต สคริปต์หลายระยะเวลา fallback และคำตอบกรรมการ",
        status: "done",
        version: PROJECT_EVIDENCE_REGISTRY_VERSION,
        evidenceDate: "2026-07-30",
        detailRoute: "/evaluation/evidence/wp6",
        capabilitySummary:
            "Project Evidence Dashboard เป็นจุดเข้าหลักของหลักฐาน WP1–WP6",
        evidence: [
            {
                id: "wp6-dashboard",
                label: "implemented",
                title: "Project Evidence Dashboard",
                summary:
                    "Registry แบบ versioned แสดง Overview และรายละเอียดตาม WP โดยไม่ parse Markdown หรือเรียก AI",
                metrics: [
                    { label: "Work packages", value: "6" },
                    { label: "Evidence labels", value: "4" },
                ],
                references: [
                    PROJECT_EVIDENCE_REGISTRY_VERSION,
                    "docs/PROJECT_EVIDENCE_DASHBOARD.md",
                ],
            },
            {
                id: "wp6-defense",
                label: "implemented",
                title: "Defense package",
                summary:
                    "สคริปต์ 10/15/30/45 นาที, Live Demo fallback และ Defense Q&A จัดทำจากผลทดลองและข้อจำกัดที่ตรวจสอบย้อนกลับได้",
                metrics: [
                    { label: "Narrative playlists", value: "4 ระยะเวลา" },
                    { label: "Defense Q&A", value: "27 คำถาม" },
                ],
                references: [
                    "docs/PRESENTATION_NARRATIVE.md",
                    "docs/LIVE_DEMO_FALLBACK_PLAN.md",
                    "docs/DEFENSE_QA.md",
                ],
            },
            {
                id: "wp6-rehearsal",
                label: "pending_limited",
                title: "Optional presentation rehearsal",
                summary:
                    "PO เลื่อนการซ้อมจริงเป็นงานเสริม ไม่ใช่ Done Criteria หรือ blocker ของ WP6; checklist เดิมเก็บไว้เป็นเอกสารอ้างอิง",
                metrics: [
                    { label: "สถานะ", value: "OPTIONAL / DEFERRED" },
                    { label: "Actual rehearsal", value: "0 รอบ" },
                ],
                references: ["docs/REHEARSAL_CHECKLIST.md"],
            },
        ],
        limitations: [
            "Dashboard แสดงหลักฐานที่มีและไม่ทดแทน raw artifact หรือ operational tracker",
            "ไม่มีผล rehearsal จริง; ห้ามอ้างว่ามีการซ้อมหรือมี readiness score",
        ],
        relatedRoutes: [],
    },
];

export const PROJECT_EVIDENCE_REGISTRY = {
    schemaVersion: PROJECT_EVIDENCE_REGISTRY_VERSION,
    generatedFrom: "version-controlled-registry",
    evidenceDate: "2026-07-30",
    entries,
} as const;

export function findProjectEvidenceEntry(id: string) {
    return PROJECT_EVIDENCE_REGISTRY.entries.find((entry) => entry.id === id);
}
