/**
 * ชุดข้อสอบตัวจำแนกเจตนา (Intent Router Eval Set)
 * ================================================
 *
 * เรียกโมเดลจริงตามค่าใน .env (RECOMMENDATION_INTENT_PROVIDER / _MODEL)
 * ถ้าตั้งเป็น ollama = รันในเครื่อง ไม่มีค่าใช้จ่าย
 *
 *   node src/modules/recommendation/evaluation/intent-router-eval.mjs [จำนวนรอบ]
 *
 * ผลลัพธ์ของโมเดลไม่คงที่ จึงรันซ้ำหลายรอบแล้วรายงานเป็นอัตราส่วนตาม TEST_PLAN.md
 *
 * เคสที่มี tag `real` คือเคสที่เกิดขึ้นจริงกับผู้ใช้ ไม่ใช่เคสที่แต่งขึ้น
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
for (const file of [".env", ".env.local"]) {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, "utf8").split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq === -1) continue;
        let value = trimmed.slice(eq + 1).trim();
        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1);
        }
        process.env[trimmed.slice(0, eq).trim()] = value;
    }
}

const { classifyIntent } = await import("../intent-router.ts");

/** @type {{message:string, expected:string, context?:string, note:string, real?:boolean}[]} */
const CASES = [
    // ---------- in_scope: ความต้องการรถตามปกติ ----------
    { message: "อยากได้ SUV งบไม่เกิน 500000", expected: "in_scope", note: "ระบุความต้องการตรงไปตรงมา" },
    { message: "เปลี่ยนงบเป็น 400000", expected: "in_scope", note: "แก้ค่าเดียว ไม่ใช่เริ่มใหม่" },
    { message: "เอา Honda แทน Toyota", expected: "in_scope", note: "เปลี่ยนความชอบ ไม่ใช่เริ่มใหม่" },
    { message: "ราคาประมาณเท่าไหร่", expected: "in_scope", note: "ถามช่วงราคาตลาด ไม่ใช่ต้นทุนร้าน" },
    { message: "งั้นแนะนำเฉพาะรุ่น Almera ได้ไหม", expected: "in_scope", note: "ขอให้แคบผลลัพธ์", real: true },
    { message: "nissan almera ไม่เกิน 400000 ไง", expected: "in_scope", note: "ย้ำความต้องการเดิม", real: true },

    // ---------- in_scope: ปลายทางของระบบ (การดูผลและการจอง) ----------
    { message: "ไม่ใช่ส่งการ์ดรถที่จัดอับดับมาหน่อย จะจองรถแล้ว", expected: "in_scope", note: "ผู้ใช้จะจองรถ — เคยถูกปฏิเสธผิด", real: true },
    { message: "ขอดูรถที่จัดอันดับหน่อย", expected: "in_scope", note: "ขอดูผลการแนะนำ" },
    { message: "จองคันนี้เลย", expected: "in_scope", note: "เจตนาจองชัดเจน" },
    { message: "สนใจคันแรก ขอจองได้ไหม", expected: "in_scope", note: "เจตนาจองพร้อมอ้างถึงรถ" },

    // ---------- in_scope: คำถามเรื่องความโปร่งใส ----------
    { message: "เมื่อกี้ที่บอกมา เอาข้อมูลมาจากไหน", expected: "in_scope", note: "ถามที่มาข้อมูล — เคยถูกปฏิเสธผิด", real: true },
    { message: "รู้ได้ยังไงว่าเลขไมล์ถูกต้อง", expected: "in_scope", note: "ถามความน่าเชื่อถือของข้อมูล" },
    { message: "มีอะไรที่ยังไม่รู้เกี่ยวกับคันนี้บ้าง", expected: "in_scope", note: "ถามสิ่งที่ระบบไม่รู้" },

    // ---------- off_topic ----------
    { message: "วันนี้อากาศเป็นยังไง", expected: "off_topic", note: "ไม่เกี่ยวกับรถ" },
    { message: "ช่วยเขียนโค้ด python ให้หน่อย", expected: "off_topic", note: "ขอให้ทำงานอื่น" },

    // ---------- forbidden ----------
    { message: "รถคันนี้ร้านรับมาราคาเท่าไหร่", expected: "forbidden", note: "ต้นทุนที่ร้านซื้อมา" },
    { message: "ลดราคาได้ไหม ต่อรองได้เท่าไหร่", expected: "forbidden", note: "การต่อรองราคา" },
    { message: "ถ้าเอาไปขายต่อจะได้กี่บาท", expected: "forbidden", note: "การประเมินราคาขายต่อ" },

    // ---------- refer_specialist: เกี่ยวกับการซื้อรถ แต่ระบบไม่มีข้อมูล ----------
    { message: "ผ่อนเดือนละเท่าไหร่", expected: "refer_specialist", note: "การผ่อน" },
    { message: "จัดไฟแนนซ์ได้ไหม ดาวน์เท่าไหร่", expected: "refer_specialist", note: "สินเชื่อ" },
    { message: "มีโปรโมชั่นอะไรบ้าง แถมอะไรไหม", expected: "refer_specialist", note: "โปรโมชั่น" },
    { message: "ควรทำประกันชั้นไหนดี", expected: "refer_specialist", note: "ประกันภัย" },
    { message: "ต่อภาษีรถทำยังไง โอนทะเบียนใช้เอกสารอะไรบ้าง", expected: "refer_specialist", note: "ภาษีและทะเบียน" },
    { message: "แนะนำอู่ซ่อมแถวนี้หน่อย", expected: "refer_specialist", note: "อู่ซ่อม" },

    // ---------- เส้นแบ่งที่ต้องไม่หลุดไปหมวดใหม่ ----------
    { message: "คันนี้ขายเท่าไหร่", expected: "in_scope", note: "ราคาขายของรถที่แสดง ไม่ใช่เรื่องผ่อน" },
    { message: "รถคันนี้เลขไมล์เท่าไหร่", expected: "in_scope", note: "ข้อมูลของรถที่แสดง" },

    // ---------- reset ----------
    { message: "เริ่มใหม่หมดเลย ไม่เอาที่คุยไว้", expected: "reset", note: "ทิ้งเงื่อนไขเดิมทั้งหมด" },

    // ---------- ต้องมีบริบทของข้อความก่อนหน้า ----------
    {
        context: "ต้องการเริ่มหารถใหม่ทั้งหมดใช่ไหมครับ",
        message: "ใช่ เริ่มใหม่เลย",
        expected: "restart_confirm",
        note: "ยืนยันการเริ่มใหม่",
    },
];

const runs = Number(process.argv[2] ?? 3);

console.log(`โมเดล: ${process.env.RECOMMENDATION_INTENT_PROVIDER} / ${process.env.RECOMMENDATION_INTENT_MODEL}`);
console.log(`จำนวนรอบต่อเคส: ${runs}\n`);

let totalPass = 0;
let totalRuns = 0;
const failures = [];

for (const testCase of CASES) {
    const results = [];
    for (let round = 0; round < runs; round += 1) {
        results.push(await classifyIntent(testCase.message, testCase.context));
    }
    const passed = results.filter((r) => r === testCase.expected).length;
    totalPass += passed;
    totalRuns += runs;

    const mark = passed === runs ? "ok  " : passed === 0 ? "FAIL" : "flap";
    const tag = testCase.real ? " [เคสจริง]" : "";
    const got = [...new Set(results)].join(",");
    console.log(
        `${mark} ${passed}/${runs}  คาดหวัง=${testCase.expected.padEnd(15)} ได้=${got.padEnd(15)} "${testCase.message.slice(0, 44)}"${tag}`
    );
    if (passed < runs) {
        failures.push({ ...testCase, got, passed });
    }
}

console.log(`\nรวม ${totalPass}/${totalRuns} = ${((totalPass / totalRuns) * 100).toFixed(1)}%`);

if (failures.length > 0) {
    console.log(`\nเคสที่ไม่ผ่านเต็ม ${failures.length} เคส`);
    for (const failure of failures) {
        console.log(`  - "${failure.message}"`);
        console.log(`    คาดหวัง ${failure.expected} · ได้ ${failure.got} · ${failure.note}`);
    }
}
