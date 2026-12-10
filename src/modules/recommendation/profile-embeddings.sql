-- ===============================================
-- ตาราง pgvector สำหรับ embeddings ของ requirement profile ต่อ session (Phase 5, Task 5.2)
-- รันบน Supabase SQL Editor ครั้งเดียวก่อนใช้งาน profile embeddings
-- แยกจาก message_embeddings เพื่อให้วิเคราะห์/หาลูกค้าโปรไฟล์คล้ายกันได้ชัด
-- content = สรุป profile (ไทย), metadata = { sessionId, userId, profile, createdAt }
-- ===============================================

create extension if not exists vector;

create table if not exists profile_embeddings (
  id        bigserial primary key,
  content   text,
  metadata  jsonb,
  embedding vector(1536)   -- text-embedding-3-small
);

-- similarity search function ที่ LangChain SupabaseVectorStore เรียก (queryName)
create or replace function match_profile_embeddings (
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
    1 - (profile_embeddings.embedding <=> query_embedding) as similarity
  from profile_embeddings
  where metadata @> filter
  order by profile_embeddings.embedding <=> query_embedding
  limit match_count;
end;
$$;

create index if not exists profile_embeddings_embedding_idx
  on profile_embeddings
  using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);
