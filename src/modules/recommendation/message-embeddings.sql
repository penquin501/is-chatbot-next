-- ===============================================
-- ตาราง pgvector สำหรับ embeddings ของข้อความแชท (Phase 5, Task 5.1)
-- รันบน Supabase SQL Editor ครั้งเดียวก่อนใช้งาน message embeddings
-- แยกจาก documents / paper_documents เพื่อไม่ให้ retrieval ปนกัน
-- metadata เก็บ { sessionId, cycleId, role, createdAt } ไว้กรอง/วิเคราะห์
-- ===============================================

create extension if not exists vector;

create table if not exists message_embeddings (
  id        bigserial primary key,
  content   text,
  metadata  jsonb,
  embedding vector(1536)   -- text-embedding-3-small
);

-- similarity search function ที่ LangChain SupabaseVectorStore เรียก (queryName)
create or replace function match_message_embeddings (
  query_embedding vector(1536),
  match_count int default null,
  filter jsonb default '{}'
) returns table (
  id        bigint,
  content   text,
  metadata  jsonb,
  similarity float
)
language plpgsql
as $$
#variable_conflict use_column
begin
  return query
  select
    id,
    content,
    metadata,
    1 - (message_embeddings.embedding <=> query_embedding) as similarity
  from message_embeddings
  where metadata @> filter
  order by message_embeddings.embedding <=> query_embedding
  limit match_count;
end;
$$;

-- index สำหรับ similarity search (ปรับ lists ตามจำนวนข้อมูล)
create index if not exists message_embeddings_embedding_idx
  on message_embeddings
  using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);
