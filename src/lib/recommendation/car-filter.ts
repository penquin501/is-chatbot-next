import type { CarCandidate } from "@/types/car";
import type { RecommendationProfile } from "@/types/recommendation-profile";

// เกียร์: profile = 'auto'|'manual', candidate = 'automatic'|'manual' → normalize ก่อนเทียบ
function transmissionMatches(want: string, got: string): boolean {
  const norm = (t: string) => {
    const v = (t ?? "").toLowerCase();
    if (v.startsWith("auto")) return "auto";
    if (v.startsWith("man")) return "manual";
    return v;
  };
  return norm(got) === norm(want);
}

/**
 * @deprecated Compatibility/evaluation helper only. The production UI must
 * consume backend candidate filtering from the main chat SSE flow.
 *
 * กรองรถ (ฝั่ง client) ตามเงื่อนไขที่ Car API ไม่รองรับใน request — เกียร์ / ปี / ระยะทาง
 * ใช้ field ที่มีอยู่ใน candidate response (transmission, mileageKm, year)
 * กรองเฉพาะเมื่อ profile ระบุค่าไว้ (field ที่ว่าง = ไม่กรอง)
 *
 * หมายเหตุ: งบ/ประเภท/ยี่ห้อ ส่งเข้า API ตรงๆ (API กรองให้) — ที่นี่กรองเฉพาะส่วนที่ API ไม่รองรับ
 */
export function filterCarsByProfile(
  candidates: CarCandidate[],
  profile: RecommendationProfile
): CarCandidate[] {
  return candidates.filter((c) => {
    if (
      profile.transmission &&
      c.transmission &&
      !transmissionMatches(profile.transmission, c.transmission)
    ) {
      return false;
    }
    if (
      profile.maxMileage !== null &&
      typeof c.mileageKm === "number" &&
      c.mileageKm > profile.maxMileage
    ) {
      return false;
    }
    if (
      profile.yearMin !== null &&
      typeof c.year === "number" &&
      c.year < profile.yearMin
    ) {
      return false;
    }
    if (
      profile.yearMax !== null &&
      typeof c.year === "number" &&
      c.year > profile.yearMax
    ) {
      return false;
    }
    return true;
  });
}
