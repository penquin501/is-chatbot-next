-- ===============================================
-- ตารางเก็บ feedback ของลูกค้า (Phase 8/9 — ประเมินความพึงพอใจ + ความแม่นยำ)
-- ⚠️ รันบน PostgreSQL (pg pool — ตัวเดียวกับ chat_sessions) ไม่ใช่ Supabase
--    ใช้ env PG_HOST/PG_PORT/PG_USER/PG_PASSWORD/PG_DATABASE
--
-- เก็บได้ 3 แบบในตารางเดียว (แยกด้วย target_type):
--   - expert : 👍/👎 ต่อผู้เชี่ยวชาญแต่ละคน (target_id = expertId เช่น 'finance')
--   - car    : 👍/👎 + "เลือกคันนี้" ต่อรถแต่ละคัน (target_id = carId)
--   - search : ปฏิเสธรถทั้งชุด (target_id = searchId)
-- ===============================================

create table if not exists recommendation_feedback (
  id          bigserial primary key,
  session_id  text not null,
  target_type text not null,                 -- 'expert' | 'car' | 'search'
  target_id   text not null,                 -- expertId หรือ carId
  vote        text,                          -- 'up' | 'down' | null
  selected    boolean not null default false,-- (เฉพาะ car) ลูกค้าเลือกคันนี้ = soft ground truth
  criteria_snapshot jsonb,                   -- เงื่อนไขและจำนวนผลลัพธ์ ณ รอบค้นหา
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (session_id, target_type, target_id)
);

create index if not exists recommendation_feedback_session_idx
  on recommendation_feedback (session_id);

-- (optional) query สรุปความพึงพอใจต่อผู้เชี่ยวชาญ:
-- select target_id, count(*) filter (where vote='up') as up,
--                   count(*) filter (where vote='down') as down
-- from recommendation_feedback where target_type='expert' group by target_id;
