import type {
    RecommendationProfile,
    BodyType,
    Transmission,
} from "@/modules/recommendation/profile-types";

// label ภาษาไทยของแต่ละ field (ใช้ทำสรุปอ่านง่าย เก็บลง chat_sessions.summary)
const BODY_TYPE_LABEL: Record<BodyType, string> = {
    sedan: "รถเก๋ง",
    hatchback: "แฮทช์แบ็ก",
    "mpv-suv": "SUV/MPV",
    "pickup-truck": "กระบะ",
};

const TRANSMISSION_LABEL: Record<Transmission, string> = {
    auto: "เกียร์ออโต้",
    manual: "เกียร์ธรรมดา",
};

function formatBudget(min: number | null, max: number | null): string | null {
    const fmt = (n: number) => n.toLocaleString("th-TH");

    if (min !== null && max !== null) return `งบ ${fmt(min)}–${fmt(max)} บาท`;
    if (max !== null) return `งบไม่เกิน ${fmt(max)} บาท`;
    if (min !== null) return `งบตั้งแต่ ${fmt(min)} บาท`;
    return null;
}

function formatYear(min: number | null, max: number | null): string | null {
    if (min !== null && max !== null) {
        return min === max ? `ปี ${min}` : `ปี ${min}–${max}`;
    }
    if (min !== null) return `ปี ${min} ขึ้นไป`;
    if (max !== null) return `ไม่เกินปี ${max}`;
    return null;
}

/**
 * สร้างสรุปความต้องการ (ภาษาไทย) จาก profile แบบ deterministic
 * ใส่เฉพาะ field ที่มีค่า เชื่อมด้วย " · "
 * ใช้บันทึกลง chat_sessions.summary เมื่อ requirement ครบ (READY)
 */
export function buildProfileSummary(profile: RecommendationProfile): string {
    const parts: string[] = [];

    const budget = formatBudget(profile.budgetMin, profile.budgetMax);
    if (budget) parts.push(budget);

    if (profile.preferredBodyTypes.length > 0) {
        const labels = profile.preferredBodyTypes.map(
            (t) => BODY_TYPE_LABEL[t as BodyType] ?? t
        );
        parts.push(labels.join("/"));
    }

    if (profile.preferredBrands.length > 0) {
        parts.push(`สนใจ ${profile.preferredBrands.join(", ")}`);
    }

    if (profile.avoidBrands.length > 0) {
        parts.push(`ไม่เอา ${profile.avoidBrands.join(", ")}`);
    }

    const year = formatYear(profile.yearMin, profile.yearMax);
    if (year) parts.push(year);

    if (profile.transmission) {
        parts.push(TRANSMISSION_LABEL[profile.transmission] ?? profile.transmission);
    }

    if (profile.maxMileage !== null) {
        parts.push(`วิ่งไม่เกิน ${profile.maxMileage.toLocaleString("th-TH")} กม.`);
    }

    return parts.join(" · ");
}
