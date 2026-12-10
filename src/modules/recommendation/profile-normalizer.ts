import {
    ALLOWED_BODY_TYPES,
    ALLOWED_TRANSMISSIONS,
    type BodyType,
    type Transmission,
} from "../../schema/recommendation-profile.schema.ts";

/**
 * Normalize brand (safe-level only)
 * - trim
 * - collapse spaces
 * - basic casing (ไม่ผูกกับ DB)
 */
export function normalizeBrand(value: string): string {
    return value
        .trim()
        .replace(/\s+/g, " ") // remove extra spaces
        .toLowerCase(); // ทำให้ compare ง่ายขึ้น (ยังไม่ใช่ canonical จริง)
}

/**
 * Normalize body type → map เข้า schema กลาง
 * อันนี้ทำได้ เพราะเราคุม schema เอง
 */
const BODY_TYPE_MAP: Record<string, BodyType> = {
    sedan: "sedan",
    "รถเก๋ง": "sedan",
    เก๋ง: "sedan",

    hatchback: "hatchback",
    "mpv-suv": "mpv-suv",
    "pickup-truck": "pickup-truck",

    suv: "mpv-suv",
    mpv: "mpv-suv",

    pickup: "pickup-truck",
    truck: "pickup-truck",
    กระบะ: "pickup-truck",
};

export function normalizeBodyType(value: string): BodyType | null {
    const normalized = value.trim().toLowerCase();

    const mapped = BODY_TYPE_MAP[normalized];
    if (!mapped) return null;

    return ALLOWED_BODY_TYPES.includes(mapped) ? mapped : null;
}

/**
 * Normalize budget → number
 */
export function normalizeBudget(value: string | number): number | null {
    if (typeof value === "number") {
        return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
    }

    const normalized = value.replace(/,/g, "").trim();
    const parsed = Number(normalized);

    if (!Number.isFinite(parsed) || parsed < 0) {
        return null;
    }

    return Math.trunc(parsed);
}

/**
 * Normalize ปีรถ → ปี ค.ศ. (number)
 * รองรับทั้ง ค.ศ. (เช่น 2015) และ พ.ศ. (เช่น 2558 → แปลงเป็น 2015)
 * คุมช่วงสมเหตุสมผล (1980 ถึง ปีปัจจุบัน+1) เพื่อกัน noise
 */
export function normalizeYear(value: string | number): number | null {
    const raw =
        typeof value === "number"
            ? value
            : Number(value.replace(/,/g, "").trim());

    if (!Number.isFinite(raw)) return null;

    let year = Math.trunc(raw);

    // ถ้าเป็น พ.ศ. (มากกว่าปี ค.ศ. ปัจจุบันอย่างชัดเจน) → แปลงเป็น ค.ศ.
    if (year >= 2400) {
        year -= 543;
    }

    const maxYear = new Date().getFullYear() + 1;
    if (year < 1980 || year > maxYear) return null;

    return year;
}

/**
 * Normalize เกียร์ → 'auto' | 'manual'
 */
const TRANSMISSION_MAP: Record<string, Transmission> = {
    auto: "auto",
    automatic: "auto",
    at: "auto",
    "เกียร์ออโต้": "auto",
    "ออโต้": "auto",
    "อัตโนมัติ": "auto",

    manual: "manual",
    mt: "manual",
    "เกียร์ธรรมดา": "manual",
    "ธรรมดา": "manual",
    "กระปุก": "manual",
};

export function normalizeTransmission(value: string): Transmission | null {
    const normalized = value.trim().toLowerCase();

    const mapped = TRANSMISSION_MAP[normalized];
    if (!mapped) return null;

    return ALLOWED_TRANSMISSIONS.includes(mapped) ? mapped : null;
}

/**
 * Normalize ระยะทาง (เลขไมล์) → number กิโลเมตร
 * รองรับหน่วย "หมื่น"/"แสน" แบบข้อความผ่าน extractor ที่แปลงเป็นเลขมาแล้ว
 */
export function normalizeMileage(value: string | number): number | null {
    if (typeof value === "number") {
        return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
    }

    const normalized = value.replace(/,/g, "").trim();
    const parsed = Number(normalized);

    if (!Number.isFinite(parsed) || parsed < 0) {
        return null;
    }

    return Math.trunc(parsed);
}
