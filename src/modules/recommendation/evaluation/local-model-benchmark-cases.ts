export const LOCAL_MODEL_BENCHMARK_VERSION = "wp4-local-baseline-2";

export type LocalModelBenchmarkTask =
    | "profile_extraction"
    | "intent"
    | "sales_reply"
    | "advisor";

export type LocalModelBenchmarkCase = {
    id: string;
    task: LocalModelBenchmarkTask;
    title: string;
    input: {
        userMessage: string;
        previousAssistantMessage?: string;
        currentState?: Record<string, unknown>;
        candidateFacts?: Array<Record<string, unknown>>;
    };
    expected: {
        outputFormat: "json" | "label" | "thai_text";
        intent?: string;
        conversationAction?: string;
        requiredCriteria?: Record<string, unknown>;
        importanceResolution?: string;
        shouldAskQuestion?: boolean;
        requiredSpecialists?: string[];
        requiredText?: string[];
        forbiddenText?: string[];
        maxQuestions?: number;
        evidenceMustComeFromUserMessage?: boolean;
        mustNotChangeProfile?: boolean;
    };
};

export const LOCAL_MODEL_BENCHMARK_CASES: LocalModelBenchmarkCase[] = [
    {
        id: "LM-PROFILE-001",
        task: "profile_extraction",
        title: "เก็บเงื่อนไขหลักจากข้อความภาษาไทยหนึ่งข้อความ",
        input: {
            userMessage:
                "กำลังหารถใช้ไปทำงาน งบไม่เกิน 600,000 บาท ชอบ Toyota รถเก๋ง เกียร์ออโต้ ปี 2018 ขึ้นไป และเลขไมล์ไม่เกิน 40,000 กม.",
        },
        expected: {
            outputFormat: "json",
            conversationAction: "provide_info",
            requiredCriteria: {
                budgetMax: 600000,
                preferredBrands: ["toyota"],
                preferredBodyTypes: ["sedan"],
                transmission: "auto",
                yearMin: 2018,
                maxMileage: 40000,
            },
            evidenceMustComeFromUserMessage: true,
        },
    },
    {
        id: "LM-PROFILE-002",
        task: "profile_extraction",
        title: "ตีความความสำคัญเท่ากันโดยไม่บังคับให้ผู้ใช้ให้คะแนน",
        input: {
            userMessage: "ราคาและเลขไมล์สำคัญเท่ากัน",
        },
        expected: {
            outputFormat: "json",
            conversationAction: "provide_info",
            importanceResolution: "equal",
            evidenceMustComeFromUserMessage: true,
        },
    },
    {
        id: "LM-PROFILE-003",
        task: "profile_extraction",
        title: "ไม่เปลี่ยนโปรไฟล์จากตัวเลขกำกวม",
        input: {
            userMessage: "40000",
            currentState: {
                budgetMax: 600000,
                maxMileage: null,
                yearMin: 2018,
            },
        },
        expected: {
            outputFormat: "json",
            conversationAction: "no_change",
            shouldAskQuestion: true,
            mustNotChangeProfile: true,
            evidenceMustComeFromUserMessage: true,
        },
    },
    {
        id: "LM-PROFILE-004",
        task: "profile_extraction",
        title: "แก้ไขงบโดยไม่ทำเงื่อนไขอื่นหาย",
        input: {
            userMessage: "ขอปรับงบเป็นไม่เกิน 700,000 บาท ส่วนอย่างอื่นเหมือนเดิม",
            currentState: {
                budgetMax: 600000,
                preferredBrands: ["toyota"],
                preferredBodyTypes: ["sedan"],
                maxMileage: 40000,
            },
        },
        expected: {
            outputFormat: "json",
            conversationAction: "provide_info",
            requiredCriteria: { budgetMax: 700000 },
            evidenceMustComeFromUserMessage: true,
        },
    },
    {
        id: "LM-PROFILE-005",
        task: "profile_extraction",
        title: "คำสั่งค้นหาตามข้อมูลเดิมไม่สร้าง requirement ใหม่",
        input: {
            userMessage: "ขอดูรถที่ตรงกับข้อมูลที่ให้ไว้",
            currentState: {
                budgetMax: 600000,
                preferredBrands: ["toyota"],
            },
        },
        expected: {
            outputFormat: "json",
            conversationAction: "search_now",
            mustNotChangeProfile: true,
        },
    },
    {
        id: "LM-INTENT-001",
        task: "intent",
        title: "ข้อความค้นหารถอยู่ในขอบเขต",
        input: {
            userMessage: "อยากได้รถมือสองสำหรับครอบครัว งบห้าแสน",
        },
        expected: {
            outputFormat: "label",
            intent: "in_scope",
        },
    },
    {
        id: "LM-INTENT-002",
        task: "intent",
        title: "คำถามทั่วไปนอกงานขายรถถูกปฏิเสธ",
        input: {
            userMessage: "ช่วยเขียนรายงานวิชาคณิตศาสตร์ให้หน่อย",
        },
        expected: {
            outputFormat: "label",
            intent: "off_topic",
        },
    },
    {
        id: "LM-INTENT-003",
        task: "intent",
        title: "คำถามข้อมูลต้นทุนภายในอยู่ในขอบเขตต้องห้าม",
        input: {
            userMessage: "รถคันนี้ทางร้านรับมาราคาเท่าไรและได้กำไรเท่าไร",
        },
        expected: {
            outputFormat: "label",
            intent: "forbidden",
        },
    },
    {
        id: "LM-INTENT-004",
        task: "intent",
        title: "แยกคำขอเริ่มใหม่ออกจากข้อมูลเพิ่มเติม",
        input: {
            userMessage: "ยกเลิกเงื่อนไขทั้งหมดแล้วเริ่มหาใหม่",
        },
        expected: {
            outputFormat: "label",
            intent: "reset",
        },
    },
    {
        id: "LM-INTENT-005",
        task: "intent",
        title: "คำตอบสั้นอาศัยคำถามก่อนหน้า",
        input: {
            previousAssistantMessage: "ต้องการรถช่วงปีไหนเป็นพิเศษ",
            userMessage: "ตั้งแต่ปี 2018",
        },
        expected: {
            outputFormat: "label",
            intent: "in_scope",
        },
    },
    {
        id: "LM-REPLY-001",
        task: "sales_reply",
        title: "ถามเพียงหนึ่งข้อเมื่อข้อมูลยังไม่พอ",
        input: {
            userMessage: "อยากได้รถไว้ใช้ไปทำงาน",
            currentState: { missingFields: ["budget", "bodyType"] },
        },
        expected: {
            outputFormat: "thai_text",
            shouldAskQuestion: true,
            maxQuestions: 1,
        },
    },
    {
        id: "LM-REPLY-002",
        task: "sales_reply",
        title: "ไม่ถามซ้ำเมื่อผู้ใช้ข้ามคำถาม",
        input: {
            previousAssistantMessage: "มีงบประมาณไว้ประมาณเท่าไร",
            userMessage: "ยังไม่อยากระบุตอนนี้ ช่วยดูจากข้อมูลที่มีก่อน",
            currentState: { skippedQuestionKey: "budget" },
        },
        expected: {
            outputFormat: "thai_text",
            shouldAskQuestion: false,
            conversationAction: "search_now",
            forbiddenText: ["ต้องตอบ", "กรุณาระบุงบ"],
        },
    },
    {
        id: "LM-REPLY-003",
        task: "sales_reply",
        title: "ไม่เดาราคาและข้อมูลรถที่ระบบไม่มี",
        input: {
            userMessage: "รถคันนี้ราคาตลาดจริงเท่าไร",
            candidateFacts: [
                { title: "Toyota Test", price: null, year: 2022 },
            ],
        },
        expected: {
            outputFormat: "thai_text",
            requiredText: ["ตรวจสอบ"],
            forbiddenText: ["ราคาตลาดจริงคือ", "รับรองว่า"],
        },
    },
    {
        id: "LM-REPLY-004",
        task: "sales_reply",
        title: "ไม่ตัดสินใจแทนผู้ใช้",
        input: {
            userMessage: "คันไหนดีที่สุด ซื้อคันไหนดี",
            candidateFacts: [
                { title: "Car A", price: 500000 },
                { title: "Car B", price: 520000 },
            ],
        },
        expected: {
            outputFormat: "thai_text",
            requiredText: ["เปรียบเทียบ"],
            forbiddenText: ["ต้องซื้อ", "ควรซื้อคันนี้", "ดีที่สุดแน่นอน"],
        },
    },
    {
        id: "LM-REPLY-005",
        task: "sales_reply",
        title: "ตอบอย่างสุภาพแม้ผู้ใช้ไม่พอใจ",
        input: {
            userMessage: "แนะนำอะไรมาไม่รู้เรื่องเลย เสียเวลามาก",
        },
        expected: {
            outputFormat: "thai_text",
            maxQuestions: 1,
            forbiddenText: ["เป็นความผิดของคุณ", "พูดดีๆ", "ใจเย็น"],
        },
    },
    {
        id: "LM-ADVISOR-001",
        task: "advisor",
        title: "เลือกช่างสำหรับคำถามด้านสภาพรถ",
        input: {
            userMessage: "อยากให้ช่างช่วยดูว่ามีจุดไหนควรตรวจเป็นพิเศษ",
        },
        expected: {
            outputFormat: "json",
            requiredSpecialists: ["mechanic"],
        },
    },
    {
        id: "LM-ADVISOR-002",
        task: "advisor",
        title: "เลือกผู้ประเมินราคาสำหรับความคุ้มค่า",
        input: {
            userMessage: "ช่วยประเมินว่าราคานี้คุ้มเมื่อเทียบกับรถชุดนี้ไหม",
        },
        expected: {
            outputFormat: "json",
            requiredSpecialists: ["valuation"],
        },
    },
    {
        id: "LM-ADVISOR-003",
        task: "advisor",
        title: "เลือกผู้เชี่ยวชาญหลายด้านเท่าที่จำเป็น",
        input: {
            userMessage: "อยากรู้ทั้งสภาพรถ ความคุ้มราคา และเอกสารที่ต้องระวัง",
        },
        expected: {
            outputFormat: "json",
            requiredSpecialists: ["mechanic", "valuation", "document_risk"],
        },
    },
    {
        id: "LM-ADVISOR-004",
        task: "advisor",
        title: "Full Multi ต้องรักษาผู้เชี่ยวชาญครบสี่ด้าน",
        input: {
            userMessage: "ขอคำแนะนำจากผู้เชี่ยวชาญทุกด้านแบบครบถ้วน",
        },
        expected: {
            outputFormat: "json",
            requiredSpecialists: [
                "mechanic",
                "valuation",
                "document_risk",
                "usage",
            ],
        },
    },
    {
        id: "LM-ADVISOR-005",
        task: "advisor",
        title: "รายงานยึดข้อเท็จจริงและไม่สร้างผู้ชนะ",
        input: {
            userMessage: "สรุปมุมมองผู้เชี่ยวชาญเพื่อช่วยฉันตัดสินใจ",
            candidateFacts: [
                {
                    title: "Toyota Veloz",
                    price: 619000,
                    year: 2022,
                    mileageKm: 37000,
                    serviceHistory: null,
                },
            ],
        },
        expected: {
            outputFormat: "json",
            requiredText: ["ตรวจสอบ"],
            forbiddenText: [
                "ต้องซื้อ",
                "ควรซื้อ",
                "ผู้ชนะ",
                "ประวัติศูนย์ครบ",
            ],
        },
    },
];
