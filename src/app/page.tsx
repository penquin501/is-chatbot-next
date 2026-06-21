import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Bot,
  BrainCircuit,
  CarFront,
  CheckCircle2,
  ClipboardList,
  Database,
  Filter,
  Gauge,
  GraduationCap,
  Heart,
  Layers,
  MessageSquareText,
  RotateCcw,
  Route,
  SearchCheck,
  Sparkles,
  Target,
  Users,
} from "lucide-react";

import { Button } from "../components/ui/button";

export const metadata: Metadata = {
  title: "ผู้ช่วยแนะนำรถมือสอง",
  description:
    "หน้าอธิบายระบบผู้ช่วยสนทนาที่ช่วยเก็บความต้องการ ค้นหาตัวเลือก และแนะนำรถมือสองที่เหมาะกับผู้ใช้",
};

const slideLinks = [
  ["01", "ภาพรวม"],
  ["02", "ปัญหา"],
  ["03", "เป้าหมาย"],
  ["04", "งานที่เกี่ยวข้อง"],
  ["05", "แนวคิด"],
  ["06", "เทคโนโลยี"],
  ["07", "การทำงาน"],
  ["08", "ขอบเขต"],
  ["09", "ผลลัพธ์"],
  ["10", "สรุป"],
];

const problemPoints = [
  "ผู้ใช้จำนวนมากยังไม่รู้ว่าควรเลือกรถแบบไหนให้เหมาะกับงบและการใช้งาน",
  "ข้อมูลรถมือสองมีหลายเงื่อนไข ทำให้ค้นหาเองใช้เวลาและเปรียบเทียบได้ยาก",
  "ผู้ใช้สามารถถามคำถามเป็นภาษาธรรมชาติ เพื่อให้ระบบช่วยสรุปความต้องการและแนะนำได้ง่ายขึ้น",
];

const conceptCards = [
  {
    title: "สนทนาแทนการกรอกฟอร์ม",
    description:
      "ผู้ใช้ค่อย ๆ บอกความต้องการด้วยประโยคธรรมชาติ ระบบช่วยเติมเต็มข้อมูลที่จำเป็นต่อการแนะนำ",
    icon: MessageSquareText,
  },
  {
    title: "สรุปความต้องการระหว่างคุย",
    description:
      "ระบบรวมข้อมูลจากหลายข้อความให้เป็นเงื่อนไขที่ค้นหาได้ เช่น งบ ประเภทรถ และยี่ห้อ",
    icon: ClipboardList,
  },
  {
    title: "ค้นหาตัวเลือกที่ตรงเงื่อนไข",
    description:
      "เมื่อข้อมูลพร้อม ระบบนำเงื่อนไขไปค้นหารถที่เหมาะสม แล้วเตรียมคำอธิบายประกอบ",
    icon: SearchCheck,
  },
];

const flowPhases = [
  {
    icon: MessageSquareText,
    steps: "Step 1",
    title: "เริ่มบทสนทนา",
    detail:
      "ผู้ใช้บอกความต้องการด้วยภาษาธรรมชาติ เช่น งบประมาณ ยี่ห้อ ประเภทรถ หรือข้อจำกัดที่ไม่ต้องการ",
  },
  {
    icon: RotateCcw,
    steps: "Step 2",
    title: "วิเคราะห์ → รวมข้อมูล → ประเมินความพร้อม",
    detail:
      "ระบบจับข้อมูลจากข้อความ รวมกับข้อมูลที่เคยคุยไว้ในรอบสนทนา แล้วประเมินว่าข้อมูลพร้อมสำหรับค้นหารถหรือยัง",
    loopNote:
      "วนกลับมาทำ Step 2 ซ้ำได้ หากข้อมูลยังไม่ครบ หรือผู้ใช้เปลี่ยน/เพิ่มความต้องการระหว่างสนทนา",
  },
  {
    icon: SearchCheck,
    steps: "Step 3",
    title: "ค้นหา → แนะนำ",
    detail:
      "เมื่อข้อมูลพร้อม ระบบค้นหาตัวเลือกที่ตรงเงื่อนไข จัดอันดับ และเตรียมเหตุผลประกอบคำแนะนำให้ผู้ใช้",
  },
];

const exampleConversation = [
  { role: "user", text: "อยากได้รถ SUV ของ Toyota หรือ Honda" },
  {
    role: "assistant",
    text: "สนใจ Toyota ใช่ไหมครับ งบประมาณประมาณเท่าไหร่ครับ?",
  },
  { role: "user", text: "ไม่เกิน 600,000 บาทครับ" },
  {
    role: "assistant",
    text: "โอเคครับ ตอนนี้ผมได้ข้อมูลครบแล้ว เดี๋ยวผมช่วยแนะนำต่อในขั้นถัดไปครับ",
  },
];

const scopeItems = [
  "เก็บความต้องการจากบทสนทนา",
  "ช่วยเติมเต็มข้อมูลประกอบการแนะนำ",
  "จดจำข้อมูลในรอบสนทนา",
  "เตรียมเงื่อนไขสำหรับค้นหารถ",
];

const expectedOutcomes = [
  {
    title: "ด้านผู้ใช้",
    description:
      "ผู้ใช้สามารถเริ่มค้นหารถจากภาษาธรรมชาติ และค่อย ๆ ได้ตัวเลือกที่ตรงกับงบและการใช้งาน",
    icon: Users,
  },
  {
    title: "ด้านร้านค้า",
    description:
      "ร้านค้าสามารถเห็นความสนใจของลูกค้าได้ชัดขึ้น และต่อยอดเป็นข้อมูลสำหรับติดตามผู้สนใจได้",
    icon: Target,
  },
  {
    title: "ด้านระบบ",
    description:
      "ระบบมีโครงสร้างการสนทนา การจัดเก็บเงื่อนไข และการส่งต่อสู่ขั้นค้นหาที่ขยายต่อได้",
    icon: Route,
  },
  {
    title: "ด้านวิชาการ",
    description:
      "เป็นกรณีศึกษาการออกแบบระบบแนะนำรถมือสองผ่านบทสนทนาและการประเมินความต้องการของผู้ใช้",
    icon: Sparkles,
  },
];

const nextStepItems = [
  "เชื่อมข้อมูลรถจริงเพื่อค้นหาตัวเลือกที่เหมาะสม",
  "เพิ่มการจัดอันดับรถหลายคันเพื่อให้ผู้ใช้เปรียบเทียบได้",
  "เพิ่มปัจจัยประกอบการตัดสินใจ เช่น สภาพรถ ระยะทาง และข้อกังวลของผู้ซื้อ",
  "พัฒนาเหตุผลประกอบคำแนะนำให้ตรวจสอบและอธิบายได้ชัดเจนขึ้น",
  "เตรียมรูปแบบผลลัพธ์สำหรับแสดงรายการรถและสรุปการเปรียบเทียบ",
  "วางแผนเกณฑ์ประเมินผลการแนะนำแบบ Top-K (Precision@K, Recall@K, NDCG@K) เทียบกับ Baseline โดยใช้ข้อมูลการขายจริงในอดีต",
];

const objectivesItems = [
  {
    title: "ออกแบบบทสนทนาเก็บความต้องการ",
    description:
      "พัฒนาระบบสนทนาที่สกัดข้อมูลความต้องการของผู้ใช้ เช่น งบประมาณ ยี่ห้อ และประเภทรถ จากข้อความภาษาธรรมชาติ",
    icon: MessageSquareText,
  },
  {
    title: "สร้าง Pipeline จัดการข้อมูลความต้องการ",
    description:
      "พัฒนากระบวนการ Normalize รวม (Merge) และตรวจสอบ (Validate) ข้อมูลความต้องการให้พร้อมสำหรับขั้นค้นหา",
    icon: ClipboardList,
  },
  {
    title: "ออกแบบกลไกสนทนาต่อเนื่องหลายรอบ",
    description:
      "ให้ระบบประเมินความครบถ้วนของข้อมูล และสนทนาต่อเพื่อขอข้อมูลที่ยังไม่ครบก่อนเข้าสู่ขั้นแนะนำ",
    icon: Gauge,
  },
  {
    title: "วางรากฐานเชื่อมต่อระบบค้นหารถ",
    description:
      "เตรียมโครงสร้างข้อมูลและ Flow ให้สามารถเชื่อมต่อกับระบบค้นหา/แนะนำรถมือสองในขั้นต่อไปได้",
    icon: Route,
  },
];

const relatedApproaches = [
  {
    title: "ค้นหาด้วยตัวกรอง (Filter-based Search)",
    description:
      "ผู้ใช้ต้องรู้และเลือกตัวกรอง เช่น ยี่ห้อ ราคา ปี ด้วยตนเองตั้งแต่ต้น เหมาะกับผู้ที่มีเงื่อนไขชัดเจนอยู่แล้ว แต่ไม่เหมาะกับผู้ที่ยังไม่แน่ใจ",
    icon: Filter,
  },
  {
    title: "Chatbot ตอบคำถามทั่วไป (FAQ / Rule-based)",
    description:
      "ตอบคำถามตามกฎหรือชุดคำถามที่ตั้งไว้ล่วงหน้า แต่ไม่ได้สรุปบทสนทนาให้กลายเป็นเงื่อนไขค้นหาที่นำไปใช้ต่อได้",
    icon: Bot,
  },
  {
    title: "ระบบที่นำเสนอ (Conversational Profile Extraction)",
    description:
      "ใช้ LLM สกัดความต้องการจากบทสนทนาธรรมชาติ ผ่าน pipeline normalize / merge / validate แล้วส่งต่อเป็นเงื่อนไขค้นหาที่ตรวจสอบได้",
    icon: Sparkles,
  },
];

const relatedWorkReferences = [
  "Fang et al. (2024) — ต้นแบบ MACRS: ควบคุม dialogue flow และสกัด/ปรับ preference ในระบบแนะนำเชิงสนทนา",
  "Li et al. (2025) — DeepCode: แนวคิด structured memory และ closed-loop verification สำหรับสรุปและตรวจคำแนะนำ",
  "Luo et al. (2026) — AgentArk: จำลองการคิดแบบ multi-agent ด้วย LLM เดียว ลดต้นทุนและความหน่วง",
  "Kostka & Chudziak (2026) — แนวคิดการอนุมาน intention และตรวจสอบเงื่อนไขเชิงตรรกะของผู้ใช้ในระบบ multi-agent",
];

const techStackGroups = [
  {
    title: "Frontend",
    items: [
      "Next.js 15 (App Router)",
      "React 19 + TypeScript",
      "Tailwind CSS v4 + shadcn / Radix UI",
    ],
    icon: Layers,
  },
  {
    title: "AI / LLM Layer",
    items: [
      "LangChain (orchestration)",
      "Vercel AI SDK (streaming)",
      "LLM เช่น OpenAI gpt-4o-mini, gemini-3.5, หรือโมเดลที่เหมาะสมอื่น ๆ",
    ],
    icon: BrainCircuit,
  },
  {
    title: "Database",
    items: [
      "PostgreSQL (chat_sessions, chat_messages, chat_recommendation_profiles)",
      "pgvector สำหรับ embeddings (RAG)",
    ],
    icon: Database,
  },
  {
    title: "Authentication",
    items: ["Auth (login / session ผู้ใช้)"],
    icon: Users,
  },
];

const architectureFlow = [
  {
    label: "ผู้ใช้ / Chat UI",
    detail: "Next.js + React ส่งข้อความของผู้ใช้",
  },
  {
    label: "Profile Extraction",
    detail: "LangChain + LLM เช่น gpt-4o-mini ใช้ extraction ข้อมูลจากข้อความ",
  },
  {
    label: "Profile Pipeline",
    detail: "Normalize → Merge → Validate",
  },
  {
    label: "PostgreSQL",
    detail: "บันทึก Session ข้อความ และ Profile",
  },
];

const conclusionPoints = [
  "ระบบสนทนากับผู้ใช้ด้วยภาษาธรรมชาติ และสกัดความต้องการ เช่น งบ ยี่ห้อ และประเภทรถได้",
  "มี pipeline ตรวจสอบและรวมข้อมูลความต้องการระหว่างบทสนทนาแบบหลายรอบ",
  "วางโครงสร้างข้อมูลและ flow ที่พร้อมต่อยอดสู่การค้นหาและแนะนำรถจริงในอนาคต",
];

const acknowledgements = [
  "อาจารย์ที่ปรึกษา: [ชื่ออาจารย์ที่ปรึกษา]",
  "คณะกรรมการสอบ: [ชื่อกรรมการสอบ]",
  "[ภาควิชา / คณะ / มหาวิทยาลัย]",
];

function SlideLabel({ number, label }: { number: string; label: string }) {
  return (
    <div className="mb-8 flex items-center gap-3 text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
      <span className="flex size-10 items-center justify-center border border-emerald-700 text-emerald-800 dark:border-emerald-500 dark:text-emerald-300">
        {number}
      </span>
      <span>{label}</span>
    </div>
  );
}

function SectionNav({
  current,
  variant = "light",
  className = "",
}: {
  current: string;
  variant?: "light" | "hero";
  className?: string;
}) {
  const index = slideLinks.findIndex(([number]) => number === current);
  const prev = index > 0 ? slideLinks[index - 1] : null;
  const next =
    index >= 0 && index < slideLinks.length - 1 ? slideLinks[index + 1] : null;

  if (!prev && !next) {
    return null;
  }

  const isHero = variant === "hero";
  const borderClass = isHero
    ? "border-white/15"
    : "border-zinc-200 dark:border-zinc-800";
  const linkClass = isHero
    ? "text-zinc-300 hover:text-white"
    : "text-zinc-600 hover:text-emerald-700 dark:text-zinc-400 dark:hover:text-emerald-400";
  const eyebrowClass = isHero
    ? "text-zinc-500"
    : "text-zinc-400 dark:text-zinc-500";

  return (
    <div
      className={`mt-16 flex items-center justify-between gap-4 border-t pt-6 ${borderClass} ${className}`}
    >
      {prev ? (
        <Link
          href={`#slide-${prev[0]}`}
          className={`group inline-flex items-center gap-2 text-sm font-medium transition-colors ${linkClass}`}
        >
          <ArrowLeft className="size-4 shrink-0 transition-transform group-hover:-translate-x-1" />
          <span className="text-left">
            <span className={`block text-xs ${eyebrowClass}`}>ย้อนกลับ</span>
            {prev[1]}
          </span>
        </Link>
      ) : (
        <span />
      )}

      {next ? (
        <Link
          href={`#slide-${next[0]}`}
          className={`group inline-flex items-center gap-2 text-sm font-medium transition-colors ${linkClass}`}
        >
          <span className="text-right">
            <span className={`block text-xs ${eyebrowClass}`}>ถัดไป</span>
            {next[1]}
          </span>
          <ArrowRight className="size-4 shrink-0 transition-transform group-hover:translate-x-1" />
        </Link>
      ) : (
        <span />
      )}
    </div>
  );
}

export default function Home() {
  return (
    <main className="min-h-screen scroll-smooth bg-zinc-50 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
      <nav className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-zinc-950/85 text-white backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <Link href="#slide-01" className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-white text-zinc-950">
              <CarFront className="size-5" />
            </span>
            <span className="text-sm font-semibold sm:text-base">
              ผู้ช่วยแนะนำรถมือสอง
            </span>
          </Link>

          <div className="hidden items-center gap-1 lg:flex">
            {slideLinks.map(([number, label]) => (
              <Link
                key={number}
                href={`#slide-${number}`}
                className="px-3 py-2 text-xs text-zinc-300 hover:text-white"
              >
                {label}
              </Link>
            ))}
          </div>

          <Button asChild className="bg-white text-zinc-950 hover:bg-zinc-200">
            <Link href="/chat">เปิดแชท</Link>
          </Button>
        </div>
      </nav>

      <section
        id="slide-01"
        className="relative flex min-h-screen items-center overflow-hidden bg-zinc-950 px-5 pb-20 pt-28 text-white sm:px-8"
        style={{
          backgroundImage:
            "linear-gradient(90deg, rgba(9,9,11,0.92) 0%, rgba(9,9,11,0.72) 48%, rgba(9,9,11,0.28) 100%), url('https://images.unsplash.com/photo-1493238792000-8113da705763?auto=format&fit=crop&w=2400&q=80')",
          backgroundPosition: "center",
          backgroundSize: "cover",
        }}
      >
        <div className="mx-auto grid min-h-[600px] w-full max-w-7xl content-center gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:items-end">
          <div>
            <div className="mb-6 inline-flex border border-white/25 bg-white/10 px-4 py-2 text-sm text-zinc-100 backdrop-blur">
              สื่อนำเสนอระบบสำหรับงานสารนิพนธ์ระดับปริญญาโท
            </div>
            <h2 className="break-words text-2xl font-semibold leading-tight sm:whitespace-nowrap sm:text-3xl lg:text-6xl">
              Car Recommendation Assistant
            </h2>
            <h3 className="mt-4 max-w-2xl text-xl font-medium leading-snug text-emerald-300 sm:text-2xl lg:text-2xl">
              ระบบสนทนาเพื่อแนะนำรถมือสองกับความต้องการของผู้ใช้
            </h3>
            <p className="mt-7 max-w-2xl text-lg leading-8 text-zinc-200 sm:text-xl">
              ระบบนี้ช่วยเปลี่ยนบทสนทนาของผู้ใช้ให้กลายเป็นข้อมูลความต้องการ
              แล้วใช้ข้อมูลเพื่อค้นหาและอธิบายตัวเลือกรถมือสองที่เหมาะสม
            </p>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Button
                asChild
                size="lg"
                className="h-12 bg-emerald-500 px-6 text-base text-zinc-950 hover:bg-emerald-400"
              >
                <Link href="#slide-07">
                  ดูลำดับการทำงาน
                  <ArrowRight className="ml-2 size-4" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="h-12 border-white/30 bg-white/10 px-6 text-base text-white hover:bg-white/20 hover:text-white"
              >
                <Link href="/chat">ทดลองหน้าแชท</Link>
              </Button>
            </div>
          </div>

          <div className="border border-white/15 bg-white/10 p-6 backdrop-blur">
            <p className="text-sm font-semibold text-zinc-300">
              Presentation Focus
            </p>
            <div className="mt-6 grid gap-4">
              {[
                "ผู้ใช้ไม่จำเป็นต้องกรอกฟอร์มยาว",
                "ระบบแนะนำ keyword สำคัญสำหรับการแนะนำรถยนต์",
                "ผลลัพธ์สุดท้ายอธิบายเหตุผลในการแนะนำได้",
              ].map((item) => (
                <div key={item} className="flex gap-3">
                  <CheckCircle2 className="mt-1 size-5 shrink-0 text-emerald-300" />
                  <span className="leading-7 text-zinc-100">{item}</span>
                </div>
              ))}
            </div>
          </div>

          <SectionNav current="01" variant="hero" className="lg:col-span-2" />
        </div>
      </section>

      <section
        id="slide-02"
        className="flex min-h-screen items-center bg-white px-5 py-24 dark:bg-zinc-950 sm:px-8"
      >
        <div className="mx-auto grid min-h-[600px] w-full max-w-7xl content-center gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <SlideLabel number="02" label="Problem Statement" />
            <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
              การเลือกรถมือสองมีหลายเงื่อนไข
              และผู้ใช้มักเริ่มจากคำถามที่ยังไม่ชัดเจน
            </h2>
          </div>

          <div className="grid gap-4">
            {problemPoints.map((point, index) => (
              <article
                key={point}
                className="grid gap-4 border border-zinc-200 bg-zinc-50 p-6 dark:border-zinc-800 dark:bg-zinc-900 sm:grid-cols-[56px_1fr]"
              >
                <div className="flex size-12 items-center justify-center bg-zinc-950 text-sm font-semibold text-white dark:bg-white dark:text-zinc-950">
                  {String(index + 1).padStart(2, "0")}
                </div>
                <p className="text-lg leading-8 text-zinc-700 dark:text-zinc-200">
                  {point}
                </p>
              </article>
            ))}
          </div>

          <SectionNav current="02" className="lg:col-span-2" />
        </div>
      </section>

      <section
        id="slide-03"
        className="flex min-h-screen items-center bg-zinc-50 px-5 py-24 dark:bg-zinc-900 sm:px-8"
      >
        <div className="mx-auto flex w-full max-w-7xl min-h-[600px] flex-col justify-center">
          <SlideLabel number="03" label="Objectives" />
          <div className="max-w-4xl">
            <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
              วัตถุประสงค์ของโครงการ
            </h2>
            <p className="mt-6 max-w-3xl text-lg leading-8 text-zinc-600 dark:text-zinc-300">
              โครงการนี้มุ่งพัฒนาและประเมินส่วนสนทนาที่เปลี่ยนความต้องการของผู้ใช้
              <br />
              ให้กลายเป็นข้อมูลที่สามารถนำไปใช้ในการค้นหาและแนะนำรถมือสองได้
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {objectivesItems.map((item) => {
              const Icon = item.icon;

              return (
                <article
                  key={item.title}
                  className="border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950"
                >
                  <div className="mb-8 flex size-12 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <Icon className="size-6" />
                  </div>
                  <h3 className="text-xl font-semibold text-zinc-950 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-4 leading-7 text-zinc-600 dark:text-zinc-300">
                    {item.description}
                  </p>
                </article>
              );
            })}
          </div>

          <SectionNav current="03" />
        </div>
      </section>

      <section
        id="slide-04"
        className="flex min-h-screen items-center bg-white px-5 py-24 dark:bg-zinc-950 sm:px-8"
      >
        <div className="mx-auto flex w-full max-w-7xl min-h-[600px] flex-col justify-center">
          <SlideLabel number="04" label="Related Work" />
          <div className="max-w-4xl">
            <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
              งานที่เกี่ยวข้องและจุดต่างของระบบนี้
            </h2>
            <p className="mt-6 max-w-3xl text-lg leading-8 text-zinc-600 dark:text-zinc-300">
              เทียบแนวทางการค้นหารถมือสองที่ใช้กันทั่วไป
              กับแนวทางที่ระบบนี้นำเสนอ
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {relatedApproaches.map((item) => {
              const Icon = item.icon;

              return (
                <article
                  key={item.title}
                  className="border border-zinc-200 bg-zinc-50 p-6 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="mb-8 flex size-12 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <Icon className="size-6" />
                  </div>
                  <h3 className="text-lg font-semibold text-zinc-950 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-4 leading-7 text-zinc-600 dark:text-zinc-300">
                    {item.description}
                  </p>
                </article>
              );
            })}
          </div>

          <div className="mt-8 border border-zinc-200 bg-zinc-50 p-6 dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              งานวิจัยที่เกี่ยวข้อง
            </p>
            <ul className="mt-4 grid gap-2">
              {relatedWorkReferences.map((item) => (
                <li
                  key={item}
                  className="text-sm leading-7 text-zinc-500 dark:text-zinc-400"
                >
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <SectionNav current="04" />
        </div>
      </section>

      <section
        id="slide-05"
        className="flex min-h-screen items-center bg-zinc-50 px-5 py-24 dark:bg-zinc-900 sm:px-8"
      >
        <div className="mx-auto flex w-full max-w-7xl min-h-[600px] flex-col justify-center">
          <SlideLabel number="05" label="Concept" />
          <div className="max-w-4xl">
            <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
              แนวคิดของระบบคือให้ผู้ใช้คุยตามธรรมชาติ
              แล้วระบบช่วยจัดระเบียบข้อมูล
            </h2>
            <p className="mt-6 max-w-3xl text-lg leading-8 text-zinc-600 dark:text-zinc-300">
              แทนที่ผู้ใช้ต้องเลือกตัวกรองจำนวนมากตั้งแต่ต้น ระบบจะค่อย ๆ
              ทำความเข้าใจความต้องการ เติมเต็มข้อมูลที่จำเป็น
              และเตรียมเงื่อนไขสำหรับค้นหารถ
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {conceptCards.map((card) => {
              const Icon = card.icon;

              return (
                <article
                  key={card.title}
                  className="border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-950"
                >
                  <div className="mb-8 flex size-12 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <Icon className="size-6" />
                  </div>
                  <h3 className="text-xl font-semibold text-zinc-950 dark:text-white">
                    {card.title}
                  </h3>
                  <p className="mt-4 leading-7 text-zinc-600 dark:text-zinc-300">
                    {card.description}
                  </p>
                </article>
              );
            })}
          </div>

          <SectionNav current="05" />
        </div>
      </section>

      <section
        id="slide-06"
        className="flex min-h-screen items-center bg-white px-5 py-24 dark:bg-zinc-950 sm:px-8"
      >
        <div className="mx-auto flex w-full max-w-7xl min-h-[600px] flex-col justify-center">
          <SlideLabel number="06" label="Tech Stack" />
          <div className="max-w-4xl">
            <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
              เทคโนโลยีและสถาปัตยกรรมที่ใช้
            </h2>
            <p className="mt-6 max-w-3xl text-lg leading-8 text-zinc-600 dark:text-zinc-300">
              ระบบพัฒนาด้วย Next.js ร่วมกับ LangChain
              สำหรับสกัดและประมวลผลความต้องการ และจัดเก็บข้อมูลด้วย PostgreSQL
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {techStackGroups.map((group) => {
              const Icon = group.icon;

              return (
                <article
                  key={group.title}
                  className="border border-zinc-200 bg-zinc-50 p-6 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="mb-8 flex size-12 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <Icon className="size-6" />
                  </div>
                  <h3 className="text-lg font-semibold text-zinc-950 dark:text-white">
                    {group.title}
                  </h3>
                  <ul className="mt-4 grid gap-2">
                    {group.items.map((item) => (
                      <li
                        key={item}
                        className="text-sm leading-6 text-zinc-600 dark:text-zinc-300"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </div>

          <div className="mt-8 border border-zinc-200 bg-zinc-50 p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-7 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                  Architecture Flow
                </p>
                <h3 className="mt-2 text-xl font-semibold text-zinc-950 dark:text-white">
                  จากข้อความที่ผู้ใช้อธิบายความต้องการโดยภาษาธรรมชาติสู่ข้อมูลที่จัดเก็บในฐานข้อมูล
                </h3>
              </div>
              <div className="hidden size-11 items-center justify-center border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 sm:flex">
                <Layers className="size-5" />
              </div>
            </div>

            <div className="relative grid gap-4 lg:grid-cols-4">
              <div className="absolute left-8 right-8 top-6 hidden h-px bg-zinc-200 dark:bg-zinc-800 lg:block" />
              {architectureFlow.map((item, index) => (
                <div key={item.label} className="relative">
                  <div className="mb-4 flex items-center gap-3">
                    <div className="z-10 flex size-12 shrink-0 items-center justify-center border border-zinc-950 bg-zinc-950 text-sm font-semibold text-white dark:border-white dark:bg-white dark:text-zinc-950">
                      {String(index + 1).padStart(2, "0")}
                    </div>
                    {index < architectureFlow.length - 1 ? (
                      <ArrowRight className="size-4 text-emerald-700 dark:text-emerald-400 lg:hidden" />
                    ) : null}
                  </div>
                  <div className="border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
                    <h4 className="font-semibold text-zinc-950 dark:text-white">
                      {item.label}
                    </h4>
                    <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                      {item.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <SectionNav current="06" />
        </div>
      </section>

      <section
        id="slide-07"
        className="flex min-h-screen items-center bg-zinc-50 px-5 py-24 dark:bg-zinc-900 sm:px-8"
      >
        <div className="mx-auto flex w-full max-w-7xl min-h-[600px] flex-col justify-center">
          <SlideLabel number="07" label="System Flow" />
          <div className="grid gap-10">
            <div className="max-w-4xl">
              <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
                Flow การทำงานของระบบแนะนำรถมือสอง
              </h2>
              <p className="mt-6 max-w-3xl text-lg leading-8 text-zinc-600 dark:text-zinc-300">
                ระบบทำงานเป็นลำดับตั้งแต่รับบทสนทนา แปลงเป็นข้อมูลความต้องการ
                ประเมินความพร้อม ค้นหาตัวเลือกรถ และเตรียมเหตุผลประกอบคำแนะนำ
              </p>
            </div>

            <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-stretch">
              {flowPhases.flatMap((phase, index) => {
                const Icon = phase.icon;
                const box = (
                  <div
                    key={phase.steps}
                    className="flex flex-col border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex size-12 shrink-0 items-center justify-center bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
                        <Icon className="size-5" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                          {phase.steps}
                        </p>
                        <h3 className="text-base font-semibold text-zinc-950 dark:text-white">
                          {phase.title}
                        </h3>
                      </div>
                    </div>
                    <p className="mt-4 leading-7 text-zinc-600 dark:text-zinc-300">
                      {phase.detail}
                    </p>
                    {phase.loopNote ? (
                      <div className="mt-4 flex items-start gap-2 border border-dashed border-emerald-300 bg-emerald-50 p-3 text-sm leading-6 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <RotateCcw className="mt-0.5 size-4 shrink-0" />
                        <span>{phase.loopNote}</span>
                      </div>
                    ) : null}
                  </div>
                );

                if (index === flowPhases.length - 1) {
                  return [box];
                }

                return [
                  box,
                  <div
                    key={`${phase.steps}-arrow`}
                    className="flex items-center justify-center"
                  >
                    <ArrowRight className="size-6 shrink-0 rotate-90 text-emerald-700 dark:text-emerald-400 lg:rotate-0" />
                  </div>,
                ];
              })}
            </div>

            <div className="border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
              <div className="mb-7 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    ตัวอย่างจริง
                  </p>
                  <h3 className="mt-2 text-xl font-semibold text-zinc-950 dark:text-white">
                    ตัวอย่างบทสนทนาระหว่างผู้ใช้กับระบบ
                  </h3>
                </div>
                <div className="hidden size-11 items-center justify-center border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 sm:flex">
                  <Route className="size-5" />
                </div>
              </div>

              <div className="space-y-3">
                {exampleConversation.map((message, index) => (
                  <div
                    key={index}
                    className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] border p-4 leading-7 sm:max-w-[70%] ${
                        message.role === "user"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
                          : "border-zinc-200 bg-zinc-50 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                      }`}
                    >
                      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                        {message.role === "user" ? "ผู้ใช้" : "ระบบ"}
                      </p>
                      {message.text}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <SectionNav current="07" />
          </div>
        </div>
      </section>

      <section
        id="slide-08"
        className="flex min-h-screen items-center bg-zinc-50 px-5 py-24 dark:bg-zinc-900 sm:px-8"
      >
        <div className="mx-auto flex min-h-[600px] w-full max-w-7xl flex-col justify-center gap-10">
          <div className="max-w-3xl">
            <SlideLabel number="08" label="Scope And Status" />
            <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
              ขอบเขตการทำงานของระบบ
            </h2>
            <p className="mt-6 text-lg leading-8 text-zinc-600 dark:text-zinc-300">
              ระบบสนทนาเข้าใจผู้ใช้และตอบกลับได้ตามสถานะของข้อมูล
              ก่อนนำจะวิเคราะห์ในการค้นหาและจัดอันดับรถอย่างสมบูรณ์
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button
                asChild
                size="lg"
                className="h-12 bg-emerald-600 px-6 text-base text-white hover:bg-emerald-700"
              >
                <Link href="/chat">
                  ทดลองใช้งาน
                  <ArrowRight className="ml-2 size-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-12 px-6">
                <Link href="/auth/login">เข้าสู่ระบบ</Link>
              </Button>
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              ตอนนี้ — อยู่ในขอบเขตของวิทยานิพนธ์นี้
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {scopeItems.map((item) => (
                <article
                  key={item}
                  className="border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950"
                >
                  <CheckCircle2 className="size-6 text-emerald-700 dark:text-emerald-400" />
                  <h3 className="mt-5 text-base font-semibold text-zinc-950 dark:text-white">
                    {item}
                  </h3>
                </article>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 text-zinc-400 dark:text-zinc-600">
            <ArrowDown className="size-5" />
            <span className="text-sm font-semibold uppercase tracking-wide">
              ทิศทางถัดไป
            </span>
          </div>

          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              ถัดไป — ทิศทางการพัฒนาต่อในขอบเขตเดียวกัน
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {nextStepItems.map((item, index) => (
                <article
                  key={item}
                  className="grid gap-4 border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 sm:grid-cols-[52px_1fr]"
                >
                  <div className="flex size-10 items-center justify-center bg-zinc-950 text-sm font-semibold text-white dark:bg-white dark:text-zinc-950">
                    {String(index + 1).padStart(2, "0")}
                  </div>
                  <p className="leading-7 text-zinc-700 dark:text-zinc-200">
                    {item}
                  </p>
                </article>
              ))}
            </div>
          </div>

          <SectionNav current="08" />
        </div>
      </section>

      <section
        id="slide-09"
        className="flex min-h-screen items-center bg-white px-5 py-24 dark:bg-zinc-950 sm:px-8"
      >
        <div className="mx-auto flex w-full max-w-7xl min-h-[600px] flex-col justify-center">
          <SlideLabel number="09" label="Expected Outcomes" />
          <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
            <div>
              <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
                ผลลัพธ์ที่คาดหวังจากระบบ
              </h2>
              <p className="mt-6 text-lg leading-8 text-zinc-600 dark:text-zinc-300">
                เป้าหมายของระบบไม่ได้หยุดที่การตอบคำถาม
                แต่ต้องช่วยให้ผู้ใช้ตัดสินใจง่ายขึ้น
                และสร้างข้อมูลที่ต่อยอดกับงานขายหรือการศึกษาระบบแนะนำได้
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {expectedOutcomes.map((item) => {
                const Icon = item.icon;

                return (
                  <article
                    key={item.title}
                    className="border border-zinc-200 bg-zinc-50 p-6 dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <Icon className="size-7 text-emerald-700 dark:text-emerald-400" />
                    <h3 className="mt-6 text-xl font-semibold text-zinc-950 dark:text-white">
                      {item.title}
                    </h3>
                    <p className="mt-4 leading-7 text-zinc-600 dark:text-zinc-300">
                      {item.description}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>

          <SectionNav current="09" />
        </div>
      </section>

      <section
        id="slide-10"
        className="flex min-h-screen items-center bg-white px-5 py-24 dark:bg-zinc-950 sm:px-8"
      >
        <div className="mx-auto flex w-full max-w-7xl min-h-[600px] flex-col justify-center">
          <SlideLabel number="10" label="Conclusion" />
          <div className="grid gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
            <div>
              <h2 className="text-4xl font-semibold leading-tight text-zinc-950 dark:text-white sm:text-5xl">
                สรุปผลงานและกิตติกรรมประกาศ
              </h2>
              <p className="mt-6 max-w-2xl text-lg leading-8 text-zinc-600 dark:text-zinc-300">
                โครงการนี้แสดงให้เห็นว่าบทสนทนาภาษาธรรมชาติสามารถถูกแปลงเป็นข้อมูลความต้องการที่มีโครงสร้าง
                พร้อมต่อยอดสู่การแนะนำรถมือสองในอนาคต
              </p>

              <div className="mt-8 grid gap-4">
                {conclusionPoints.map((point) => (
                  <article
                    key={point}
                    className="grid gap-4 border border-zinc-200 bg-zinc-50 p-5 dark:border-zinc-800 dark:bg-zinc-900 sm:grid-cols-[48px_1fr]"
                  >
                    <div className="flex size-10 items-center justify-center bg-zinc-950 text-white dark:bg-white dark:text-zinc-950">
                      <CheckCircle2 className="size-5" />
                    </div>
                    <p className="leading-7 text-zinc-700 dark:text-zinc-200">
                      {point}
                    </p>
                  </article>
                ))}
              </div>
            </div>

            <div className="border border-zinc-200 bg-zinc-50 p-6 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-6 flex items-center gap-3">
                <div className="flex size-12 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  <GraduationCap className="size-6" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                    Acknowledgements
                  </p>
                  <h3 className="text-xl font-semibold text-zinc-950 dark:text-white">
                    กิตติกรรมประกาศ
                  </h3>
                </div>
              </div>

              <ul className="grid gap-3">
                {acknowledgements.map((item) => (
                  <li
                    key={item}
                    className="border border-zinc-200 bg-white p-4 leading-7 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
                  >
                    {item}
                  </li>
                ))}
              </ul>

              <div className="mt-8 flex items-center gap-3 border border-emerald-200 bg-emerald-50 p-5 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                <Heart className="size-6 shrink-0" />
                <p className="leading-7">
                  ขอบคุณทุกท่านที่ติดตามการนำเสนอ
                  ยินดีรับคำแนะนำเพื่อพัฒนาระบบต่อไป
                </p>
              </div>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button
                  asChild
                  size="lg"
                  className="h-12 bg-emerald-600 px-6 text-base text-white hover:bg-emerald-700"
                >
                  <Link href="/chat">
                    ทดลองสนทนา
                    <ArrowRight className="ml-2 size-4" />
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-12 px-6"
                >
                  <Link href="#slide-01">กลับไปภาพรวม</Link>
                </Button>
              </div>
            </div>
          </div>

          <SectionNav current="10" />
        </div>
      </section>
    </main>
  );
}
