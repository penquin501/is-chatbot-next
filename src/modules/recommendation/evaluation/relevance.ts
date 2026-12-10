import type { RecommendationProfile } from "@/modules/recommendation/profile-types";
import type { CarCandidate } from "@/types/car";

// normalize เกียร์ 'automatic'/'auto' → 'auto', 'manual' → 'manual'
function normTransmission(t: string): string {
    const v = (t ?? "").toLowerCase();
    if (v.startsWith("auto")) return "auto";
    if (v.startsWith("man")) return "manual";
    return v;
}

/**
 * กฎ relevance (synthetic ground truth) — Phase 6
 * รถ "relevant" กับ profile เมื่อผ่าน hard constraint ที่ลูกค้าระบุทุกข้อ:
 * - งบ (price อยู่ในช่วง; price<=0 ถือว่าไม่ทราบ → ข้ามเช็คงบ)
 * - bodyType ตรงกับที่ระบุ (ถ้าระบุ)
 * - เกียร์ / ปี / ระยะทาง ตรงเงื่อนไข (ถ้าระบุ)
 * - ไม่อยู่ใน avoidBrands
 * (preferredBrands = soft preference → ไม่บังคับใน ground truth)
 */
export function isRelevant(
    car: CarCandidate,
    profile: RecommendationProfile
): boolean {
    const hasPrice = typeof car.price === "number" && car.price > 0;

    if (hasPrice && profile.budgetMax !== null && car.price > profile.budgetMax) {
        return false;
    }
    if (hasPrice && profile.budgetMin !== null && car.price < profile.budgetMin) {
        return false;
    }

    if (
        profile.preferredBodyTypes.length > 0 &&
        !profile.preferredBodyTypes.includes(car.bodyType)
    ) {
        return false;
    }

    if (
        profile.transmission &&
        car.transmission &&
        normTransmission(car.transmission) !== profile.transmission
    ) {
        return false;
    }

    if (
        profile.maxMileage !== null &&
        typeof car.mileageKm === "number" &&
        car.mileageKm > profile.maxMileage
    ) {
        return false;
    }

    if (
        profile.yearMin !== null &&
        typeof car.year === "number" &&
        car.year < profile.yearMin
    ) {
        return false;
    }
    if (
        profile.yearMax !== null &&
        typeof car.year === "number" &&
        car.year > profile.yearMax
    ) {
        return false;
    }

    if (
        profile.avoidBrands.length > 0 &&
        profile.avoidBrands.some(
            (b) => b.toLowerCase() === (car.brand ?? "").toLowerCase()
        )
    ) {
        return false;
    }

    return true;
}

/** แปลงรายการรถที่เรียงอันดับ → relevance labels (1/0) ตาม profile */
export function toLabels(
    rankedCars: CarCandidate[],
    profile: RecommendationProfile
): number[] {
    return rankedCars.map((c) => (isRelevant(c, profile) ? 1 : 0));
}
