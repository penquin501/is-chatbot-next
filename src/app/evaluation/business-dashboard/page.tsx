import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDatabase } from "@/lib/database";
import { getServerAuthenticatedUserId } from "@/lib/supabase/server-authenticated-user";
import { getBusinessDashboardMetrics } from "@/modules/recommendation/business-dashboard-metrics";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
    title: "Business Decision Dashboard",
    description: "ข้อมูลเพื่อช่วยเจ้าของธุรกิจตัดสินใจเรื่องรถและการลงทุนระบบ",
};

function value(value: number | null, suffix = "") {
    return value === null ? "ยังไม่มีหลักฐานเพียงพอ" : `${value.toLocaleString("th-TH")}${suffix}`;
}
function money(value: number | null) {
    return value === null ? "ยังไม่มีหลักฐานเพียงพอ" : `${value.toLocaleString("th-TH", { maximumFractionDigits: 0 })} บาท`;
}
function percent(value: number | null) {
    return value === null ? "ยังคำนวณไม่ได้" : `${(value * 100).toFixed(1)}%`;
}
function Card({ label, value, meaning }: { label: string; value: string; meaning: string }) {
    return <article className="border border-zinc-200 bg-white p-5"><p className="text-sm font-medium text-zinc-500">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p><p className="mt-2 text-sm text-zinc-600">{meaning}</p></article>;
}

export default async function BusinessDashboardPage() {
    await getServerAuthenticatedUserId();
    const to = new Date();
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - 30);
    const metrics = await getBusinessDashboardMetrics(getDatabase(), { from, to });
    const hasEvidence = Object.keys(metrics.evidence).length > 0;

    return <main className="min-h-screen bg-zinc-50 text-zinc-950">
        <header className="border-b border-zinc-200 bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">Owner decision view</p><h1 className="mt-1 text-2xl font-semibold">Business Dashboard</h1><p className="mt-1 text-sm text-zinc-500">ข้อมูล 30 วันล่าสุด · What happened → What it means → What to check next</p></div><Link href="/" className="inline-flex items-center gap-2 border border-zinc-300 px-3 py-2 text-sm"><ArrowLeft className="size-4" /> กลับหน้าหลัก</Link></div></header>
        <div className="mx-auto max-w-6xl space-y-6 px-5 py-8">
            <section className="border border-amber-300 bg-amber-50 p-5"><p className="font-semibold">หน้าคำตอบสำหรับการตัดสินใจ ไม่ใช่หน้ารายงานตัวเลขอย่างเดียว</p><p className="mt-1 text-sm">ตัวเลขมาจาก event และหลักฐานที่บันทึกจริง หากข้อมูลยังไม่พอ ระบบจะแสดงว่ายังสรุปไม่ได้</p></section>
            {!hasEvidence && <section className="border border-zinc-300 bg-white p-6"><h2 className="text-xl font-semibold">ยังไม่มีข้อมูลการใช้งานในช่วงนี้</h2><p className="mt-2 text-sm text-zinc-600">ต้องมีการค้นรถ กดสนใจ หรือ Booking จริงก่อนจึงจะคำนวณตัวเลขธุรกิจได้ หน้านี้ไม่เติมตัวเลขตัวอย่างแทนข้อมูลจริง</p></section>}
            <section><h2 className="mb-3 text-lg font-semibold">ลูกค้าสนใจและตัดสินใจอย่างไร</h2><div className="grid gap-4 md:grid-cols-4"><Card label="รถที่ถูกแนะนำ" value={value(metrics.funnel.recommendations, " ครั้ง")} meaning="จำนวนครั้งที่ระบบนำเสนอรถ" /><Card label="รถที่ลูกค้าสนใจ" value={value(metrics.funnel.interestedVehicles, " คัน")} meaning="นับรถไม่ซ้ำในช่วงเวลา" /><Card label="Booking สำเร็จ" value={value(metrics.funnel.confirmedBookings, " ครั้ง")} meaning="เป็นความตั้งใจ ไม่ใช่ยอดขาย" /><Card label="สนใจรถที่ไม่ว่าง" value={value(metrics.opportunity.unavailableInterest, " ครั้ง")} meaning="สัญญาณ demand ที่ stock ยังรองรับไม่ได้" /></div></section>
            <section><h2 className="mb-3 text-lg font-semibold">Booking Intent แยกตามมุมมอง</h2><div className="grid gap-4 md:grid-cols-4"><Card label="Total Booking Intent" value={value(metrics.funnel.confirmedBookings, " ครั้ง")} meaning="กิจกรรมที่ไม่ซ้ำด้วย session + vehicle + cycle" /><Card label="Customer Booking Intent Rate" value={percent(metrics.rates.customerBookingIntentRate)} meaning="session ที่มี intent ÷ session ที่มีรถ eligible ถูกนำเสนอ; ข้อมูลยังไม่พอ" /><Card label="Eligible Vehicle Booking Rate" value={percent(metrics.rates.eligibleVehicleBookingRate)} meaning="รถที่มี intent ÷ รถ eligible ที่ถูกนำเสนอ; ข้อมูลยังไม่พอ" /><Card label="ยกเลิกต่อ Booking" value={percent(metrics.rates.cancellationPerBooking)} meaning="สัญญาณที่ควรตรวจสาเหตุเพิ่มเติม" /></div><p className="mt-2 text-xs text-zinc-500">ตัวเลข Customer และ Vehicle จะแสดงเมื่อระบบมี population ของรถที่ถูกนำเสนอและรถที่ eligible ครบตาม contract</p></section>
            <section><h2 className="mb-3 text-lg font-semibold">ตัวเลขที่ใช้ตัดสินใจทางธุรกิจ</h2><div className="grid gap-4 md:grid-cols-4"><Card label="Potential Booking Value" value={money(metrics.opportunity.potentialBookingValue)} meaning="ราคารถที่ถูกจองรวม ไม่ใช่รายได้" /><Card label="Verified Sale Value" value={money(metrics.opportunity.verifiedSaleValue)} meaning="ยอดจากหลักฐานรถขาย ไม่ได้พิสูจน์ว่าเกิดจากระบบ" /><Card label="ต้นทุนที่บันทึก" value={money(metrics.opportunity.recordedCost)} meaning="ต้นทุนจาก model/system ที่มีหลักฐาน" /><Card label="ราคาเฉลี่ยรถที่สนใจ" value={money(metrics.price.interestedAverage)} meaning="ใช้ดูสัญญาณ price band ของความสนใจ" /></div></section>
            <section className="grid gap-4 md:grid-cols-2"><article className="border border-zinc-200 bg-white p-5"><h2 className="text-lg font-semibold">สถานะ Stock ที่ระบบเห็น</h2><div className="mt-4 grid grid-cols-3 gap-3 text-center"><div className="border p-3"><p className="text-2xl font-semibold">{metrics.inventory.snapshots}</p><p className="text-xs text-zinc-500">snapshots</p></div><div className="border border-emerald-200 bg-emerald-50 p-3"><p className="text-2xl font-semibold">{metrics.inventory.available}</p><p className="text-xs text-zinc-500">จองได้</p></div><div className="border border-red-200 bg-red-50 p-3"><p className="text-2xl font-semibold">{metrics.inventory.unavailable}</p><p className="text-xs text-zinc-500">ไม่ว่าง</p></div></div></article><article className="border border-zinc-200 bg-white p-5"><h2 className="text-lg font-semibold">หลักฐานที่มีในช่วงนี้</h2><div className="mt-4 space-y-2 text-sm">{Object.entries(metrics.evidence).length === 0 ? <p className="text-zinc-500">ยังไม่มีหลักฐาน</p> : Object.entries(metrics.evidence).map(([type, count]) => <div key={type} className="flex justify-between border-b border-zinc-100 pb-2"><span>{type}</span><span className="font-semibold">{count} events</span></div>)}</div></article></section>
            <section className="border border-zinc-200 bg-white p-5"><h2 className="text-lg font-semibold">ตอบคำถามธุรกิจได้แค่ไหน</h2><div className="mt-4 grid gap-3 md:grid-cols-2">{metrics.evidenceReadiness.map((item) => <div key={item.id} className="border border-zinc-200 p-4"><div className="flex items-start justify-between gap-3"><p className="font-medium">{item.question}</p><span className={`shrink-0 text-xs font-semibold ${item.status === "supported" ? "text-emerald-700" : "text-amber-700"}`}>{item.status}</span></div><p className="mt-2 text-sm text-zinc-600">{item.allowedClaim}</p>{item.missingEvidence.length > 0 && <p className="mt-2 text-xs text-zinc-500">ขาด: {item.missingEvidence.join(", ")}</p>}</div>)}</div></section>
            <section className="border border-zinc-200 bg-white p-5"><h2 className="text-lg font-semibold">ที่มาของตัวเลข</h2><div className="mt-4 space-y-2 text-sm">{metrics.provenance.map((item) => <div key={item.metric} className="border-b border-zinc-100 pb-3"><p className="font-medium">{item.metric}</p><p className="mt-1 text-zinc-600">สูตร: {item.formula}</p><p className="mt-1 text-xs text-zinc-500">ตัวหาร: {item.denominator} · source: {item.source.join(", ")} · evidence: {item.evidenceType.join(", ") || "none"}</p></div>)}</div></section>
            <section className="border border-zinc-200 bg-white p-5"><h2 className="text-lg font-semibold">ข้อจำกัดก่อนนำไปตัดสินใจ</h2><ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-zinc-600">{metrics.limitations.map((item) => <li key={item}>{item}</li>)}</ul><p className="mt-4 text-xs text-zinc-500"><Link href="/evaluation/evidence" className="underline">ดูหลักฐานการวิจัยและวิธีอ่านตัวเลข</Link></p></section>
        </div>
    </main>;
}
