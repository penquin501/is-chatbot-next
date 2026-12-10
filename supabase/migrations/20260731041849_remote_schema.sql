-- Migration unit 1: schema_changes
-- Transaction mode: transactional
-- Boundary reason: default

SET check_function_bodies = false;

DROP EXTENSION pg_net;

CREATE EXTENSION vector WITH SCHEMA public;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT DELETE, INSERT, SELECT, UPDATE ON TABLES TO anon;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, USAGE ON SEQUENCES TO anon;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON ROUTINES TO anon;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT DELETE, INSERT, SELECT, UPDATE ON TABLES TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, USAGE ON SEQUENCES TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON ROUTINES TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT DELETE, INSERT, SELECT, UPDATE ON TABLES TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, USAGE ON SEQUENCES TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON ROUTINES TO service_role;

CREATE SEQUENCE public.chat_messages_id_seq AS integer;

CREATE SEQUENCE public.chat_recommendation_profiles_id_seq;

CREATE SEQUENCE public.documents_id_seq;

CREATE SEQUENCE public.message_embeddings_id_seq;

CREATE SEQUENCE public.model_run_metrics_id_seq;

CREATE SEQUENCE public.paper_documents_id_seq;

CREATE SEQUENCE public.profile_embeddings_id_seq;

CREATE SEQUENCE public.recommendation_feedback_id_seq;

CREATE FUNCTION public.match_documents (
  filter          jsonb,
  match_count     integer,
  query_embedding public.vector
)
  RETURNS TABLE (
    id         bigint,
    content    text,
    metadata   jsonb,
    similarity double precision
  )
  LANGUAGE sql
  STABLE
  AS $function$
  select
    d.id,
    d.content,
    d.metadata,
    1 - (d.embedding <=> query_embedding) as similarity  -- distance -> similarity
  from public.documents d
  where (filter is null or filter = '{}'::jsonb or d.metadata @> filter)
  order by d.embedding <=> query_embedding
  limit match_count;
$function$;

GRANT ALL ON FUNCTION public.match_documents(jsonb, integer, public.vector) TO anon;

GRANT ALL ON FUNCTION public.match_documents(jsonb, integer, public.vector) TO authenticated;

GRANT ALL ON FUNCTION public.match_documents(jsonb, integer, public.vector) TO service_role;

CREATE FUNCTION public.match_message_embeddings (
  query_embedding public.vector,
  match_count     integer       DEFAULT NULL::integer,
  filter          jsonb         DEFAULT '{}'::jsonb
)
  RETURNS TABLE (
    id         bigint,
    content    text,
    metadata   jsonb,
    similarity double precision
  )
  LANGUAGE plpgsql
  AS $function$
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
$function$;

GRANT ALL ON FUNCTION public.match_message_embeddings(public.vector, integer, jsonb) TO anon;

GRANT ALL ON FUNCTION public.match_message_embeddings(public.vector, integer, jsonb) TO authenticated;

GRANT ALL ON FUNCTION public.match_message_embeddings(public.vector, integer, jsonb) TO service_role;

CREATE FUNCTION public.match_paper_documents (
  query_embedding public.vector,
  match_count     integer       DEFAULT NULL::integer,
  filter          jsonb         DEFAULT '{}'::jsonb
)
  RETURNS TABLE (
    id         bigint,
    content    text,
    metadata   jsonb,
    similarity double precision
  )
  LANGUAGE plpgsql
  AS $function$
  #variable_conflict use_column
  begin
    return query
    select
      id,
      content,
      metadata,
      1 - (paper_documents.embedding <=> query_embedding) as similarity
    from paper_documents
    where metadata @> filter
    order by paper_documents.embedding <=> query_embedding
    limit match_count;
  end;
  $function$;

GRANT ALL ON FUNCTION public.match_paper_documents(public.vector, integer, jsonb) TO anon;

GRANT ALL ON FUNCTION public.match_paper_documents(public.vector, integer, jsonb) TO authenticated;

GRANT ALL ON FUNCTION public.match_paper_documents(public.vector, integer, jsonb) TO service_role;

CREATE FUNCTION public.match_profile_embeddings (
  query_embedding public.vector,
  match_count     integer       DEFAULT NULL::integer,
  filter          jsonb         DEFAULT '{}'::jsonb
)
  RETURNS TABLE (
    id         bigint,
    content    text,
    metadata   jsonb,
    similarity double precision
  )
  LANGUAGE plpgsql
  AS $function$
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
$function$;

GRANT ALL ON FUNCTION public.match_profile_embeddings(public.vector, integer, jsonb) TO anon;

GRANT ALL ON FUNCTION public.match_profile_embeddings(public.vector, integer, jsonb) TO authenticated;

GRANT ALL ON FUNCTION public.match_profile_embeddings(public.vector, integer, jsonb) TO service_role;

CREATE TABLE public.chat_messages (
  id         integer                  DEFAULT nextval('public.chat_messages_id_seq'::regclass) NOT NULL,
  session_id text                     NOT NULL,
  message    jsonb                    NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER SEQUENCE public.chat_messages_id_seq OWNED BY public.chat_messages.id;

GRANT ALL ON SEQUENCE public.chat_messages_id_seq TO anon;

GRANT ALL ON SEQUENCE public.chat_messages_id_seq TO authenticated;

GRANT ALL ON SEQUENCE public.chat_messages_id_seq TO service_role;

ALTER TABLE public.chat_messages
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.chat_messages
  ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);

GRANT ALL ON public.chat_messages TO anon;

GRANT ALL ON public.chat_messages TO authenticated;

GRANT ALL ON public.chat_messages TO service_role;

CREATE INDEX chat_messages_session_id_idx ON public.chat_messages (session_id);

CREATE TABLE public.chat_recommendation_profiles (
  id                     bigint                   DEFAULT nextval('public.chat_recommendation_profiles_id_seq'::regclass) NOT NULL,
  session_id             uuid                     NOT NULL,
  user_id                uuid                     NOT NULL,
  current_profile        jsonb                    DEFAULT '{}'::jsonb NOT NULL,
  last_extracted_profile jsonb,
  is_valid               boolean                  DEFAULT true NOT NULL,
  errors                 jsonb                    DEFAULT '[]'::jsonb NOT NULL,
  created_at             timestamp with time zone DEFAULT now() NOT NULL,
  updated_at             timestamp with time zone DEFAULT now() NOT NULL
);

ALTER SEQUENCE public.chat_recommendation_profiles_id_seq OWNED BY public.chat_recommendation_profiles.id;

GRANT ALL ON SEQUENCE public.chat_recommendation_profiles_id_seq TO anon;

GRANT ALL ON SEQUENCE public.chat_recommendation_profiles_id_seq TO authenticated;

GRANT ALL ON SEQUENCE public.chat_recommendation_profiles_id_seq TO service_role;

ALTER TABLE public.chat_recommendation_profiles
  ADD CONSTRAINT chat_recommendation_profiles_pkey PRIMARY KEY (id);

ALTER TABLE public.chat_recommendation_profiles
  ADD CONSTRAINT chat_recommendation_profiles_session_id_key UNIQUE (session_id);

GRANT ALL ON public.chat_recommendation_profiles TO anon;

GRANT ALL ON public.chat_recommendation_profiles TO authenticated;

GRANT ALL ON public.chat_recommendation_profiles TO service_role;

CREATE INDEX idx_chat_recommendation_profiles_user_id ON public.chat_recommendation_profiles (user_id);

CREATE INDEX idx_chat_recommendation_profiles_session_id ON public.chat_recommendation_profiles (session_id);

CREATE TABLE public.chat_sessions (
  id         uuid                     DEFAULT gen_random_uuid() NOT NULL,
  user_id    uuid,
  title      text                     DEFAULT 'New Chat'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  summary    text                     DEFAULT ''::text NOT NULL
);

CREATE POLICY "Allow access based on session" ON public.chat_messages
  USING ((EXISTS ( SELECT 1
   FROM public.chat_sessions
  WHERE (((chat_sessions.id)::text = chat_messages.session_id) AND (chat_sessions.user_id = auth.uid())))));

ALTER TABLE public.chat_sessions
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.chat_sessions
  ADD CONSTRAINT chat_sessions_pkey PRIMARY KEY (id);

ALTER TABLE public.chat_recommendation_profiles
  ADD CONSTRAINT fk_chat_recommendation_profiles_session FOREIGN KEY (session_id) REFERENCES public.chat_sessions(id) ON DELETE CASCADE;

ALTER TABLE public.chat_sessions
  ADD CONSTRAINT chat_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);

GRANT ALL ON public.chat_sessions TO anon;

GRANT ALL ON public.chat_sessions TO authenticated;

GRANT ALL ON public.chat_sessions TO service_role;

CREATE INDEX chat_sessions_user_id_created_at_idx ON public.chat_sessions (user_id, created_at DESC);

CREATE POLICY "Allow own access" ON public.chat_sessions
  USING ((auth.uid() = user_id));

CREATE TABLE public.documents (
  id        bigint              DEFAULT nextval('public.documents_id_seq'::regclass) NOT NULL,
  content   text                NOT NULL,
  metadata  jsonb,
  embedding public.vector(1536)
);

ALTER SEQUENCE public.documents_id_seq OWNED BY public.documents.id;

GRANT ALL ON SEQUENCE public.documents_id_seq TO anon;

GRANT ALL ON SEQUENCE public.documents_id_seq TO authenticated;

GRANT ALL ON SEQUENCE public.documents_id_seq TO service_role;

ALTER TABLE public.documents
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_pkey PRIMARY KEY (id);

GRANT ALL ON public.documents TO anon;

GRANT ALL ON public.documents TO authenticated;

GRANT ALL ON public.documents TO service_role;

CREATE INDEX idx_documents_content ON public.documents USING gin (to_tsvector('simple'::regconfig, content));

CREATE INDEX idx_documents_metadata ON public.documents USING gin (metadata);

CREATE INDEX documents_embedding_idx ON public.documents USING ivfflat (embedding public.vector_cosine_ops)
  WITH (lists='100');

CREATE POLICY "Enable delete for authenticated users" ON public.documents
  FOR DELETE
  USING (true);

CREATE POLICY "Enable insert for authenticated users" ON public.documents
  FOR INSERT
  WITH CHECK (true);

CREATE POLICY "Enable read access for all users" ON public.documents
  FOR SELECT
  USING (true);

CREATE TABLE public.message_embeddings (
  id        bigint              DEFAULT nextval('public.message_embeddings_id_seq'::regclass) NOT NULL,
  content   text,
  metadata  jsonb,
  embedding public.vector(1536)
);

ALTER SEQUENCE public.message_embeddings_id_seq OWNED BY public.message_embeddings.id;

GRANT ALL ON SEQUENCE public.message_embeddings_id_seq TO anon;

GRANT ALL ON SEQUENCE public.message_embeddings_id_seq TO authenticated;

GRANT ALL ON SEQUENCE public.message_embeddings_id_seq TO service_role;

ALTER TABLE public.message_embeddings
  ADD CONSTRAINT message_embeddings_pkey PRIMARY KEY (id);

GRANT ALL ON public.message_embeddings TO anon;

GRANT ALL ON public.message_embeddings TO authenticated;

GRANT ALL ON public.message_embeddings TO service_role;

CREATE INDEX message_embeddings_embedding_idx ON public.message_embeddings USING ivfflat (embedding public.vector_cosine_ops)
  WITH (lists='100');

CREATE TABLE public.model_run_metrics (
  id                    bigint                   DEFAULT nextval('public.model_run_metrics_id_seq'::regclass) NOT NULL,
  run_id                uuid                     NOT NULL,
  session_id            uuid,
  experiment_id         text,
  role                  text                     NOT NULL,
  provider              text                     NOT NULL,
  model                 text                     NOT NULL,
  started_at            timestamp with time zone NOT NULL,
  latency_ms            integer                  NOT NULL,
  status                text                     NOT NULL,
  fallback_used         boolean                  DEFAULT false NOT NULL,
  input_tokens          bigint,
  output_tokens         bigint,
  total_tokens          bigint,
  estimated_cost_usd    numeric(16,8),
  estimated_cost_thb    numeric(16,6),
  pricing_version       text,
  exchange_rate_version text,
  error_code            text,
  created_at            timestamp with time zone DEFAULT now() NOT NULL
);

ALTER SEQUENCE public.model_run_metrics_id_seq OWNED BY public.model_run_metrics.id;

GRANT ALL ON SEQUENCE public.model_run_metrics_id_seq TO anon;

GRANT ALL ON SEQUENCE public.model_run_metrics_id_seq TO authenticated;

GRANT ALL ON SEQUENCE public.model_run_metrics_id_seq TO service_role;

ALTER TABLE public.model_run_metrics
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_estimated_cost_thb_check CHECK (estimated_cost_thb IS NULL OR estimated_cost_thb >= 0::numeric);

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_estimated_cost_usd_check CHECK (estimated_cost_usd IS NULL OR estimated_cost_usd >= 0::numeric);

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_input_tokens_check CHECK (input_tokens IS NULL OR input_tokens >= 0);

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_latency_ms_check CHECK (latency_ms >= 0);

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_output_tokens_check CHECK (output_tokens IS NULL OR output_tokens >= 0);

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_pkey PRIMARY KEY (id);

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_provider_check CHECK (provider = ANY (ARRAY['openai'::text, 'ollama'::text, 'anthropic'::text, 'openrouter'::text]));

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_role_check CHECK (role = ANY (ARRAY['intent'::text, 'profile'::text, 'sales'::text, 'advisor'::text]));

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_run_id_key UNIQUE (run_id);

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.chat_sessions(id) ON DELETE SET NULL;

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_status_check CHECK (status = ANY (ARRAY['success'::text, 'error'::text, 'blocked'::text]));

ALTER TABLE public.model_run_metrics
  ADD CONSTRAINT model_run_metrics_total_tokens_check CHECK (total_tokens IS NULL OR total_tokens >= 0);

GRANT ALL ON public.model_run_metrics TO anon;

GRANT ALL ON public.model_run_metrics TO authenticated;

GRANT ALL ON public.model_run_metrics TO service_role;

CREATE INDEX model_run_metrics_session_idx ON public.model_run_metrics (session_id, created_at);

CREATE INDEX model_run_metrics_experiment_idx ON public.model_run_metrics (experiment_id, created_at);

CREATE TABLE public.paper_documents (
  id        bigint             DEFAULT nextval('public.paper_documents_id_seq'::regclass) NOT NULL,
  content   text,
  metadata  jsonb,
  embedding public.vector(768)
);

ALTER SEQUENCE public.paper_documents_id_seq OWNED BY public.paper_documents.id;

GRANT ALL ON SEQUENCE public.paper_documents_id_seq TO anon;

GRANT ALL ON SEQUENCE public.paper_documents_id_seq TO authenticated;

GRANT ALL ON SEQUENCE public.paper_documents_id_seq TO service_role;

ALTER TABLE public.paper_documents
  ADD CONSTRAINT paper_documents_pkey PRIMARY KEY (id);

GRANT ALL ON public.paper_documents TO anon;

GRANT ALL ON public.paper_documents TO authenticated;

GRANT ALL ON public.paper_documents TO service_role;

CREATE INDEX paper_documents_embedding_idx ON public.paper_documents USING ivfflat (embedding public.vector_cosine_ops)
  WITH (lists='100');

CREATE TABLE public.profile_embeddings (
  id        bigint              DEFAULT nextval('public.profile_embeddings_id_seq'::regclass) NOT NULL,
  content   text,
  metadata  jsonb,
  embedding public.vector(1536)
);

ALTER SEQUENCE public.profile_embeddings_id_seq OWNED BY public.profile_embeddings.id;

GRANT ALL ON SEQUENCE public.profile_embeddings_id_seq TO anon;

GRANT ALL ON SEQUENCE public.profile_embeddings_id_seq TO authenticated;

GRANT ALL ON SEQUENCE public.profile_embeddings_id_seq TO service_role;

ALTER TABLE public.profile_embeddings
  ADD CONSTRAINT profile_embeddings_pkey PRIMARY KEY (id);

GRANT ALL ON public.profile_embeddings TO anon;

GRANT ALL ON public.profile_embeddings TO authenticated;

GRANT ALL ON public.profile_embeddings TO service_role;

CREATE INDEX profile_embeddings_embedding_idx ON public.profile_embeddings USING ivfflat (embedding public.vector_cosine_ops)
  WITH (lists='100');

CREATE TABLE public.recommendation_feedback (
  id          bigint                   DEFAULT nextval('public.recommendation_feedback_id_seq'::regclass) NOT NULL,
  session_id  text                     NOT NULL,
  target_type text                     NOT NULL,
  target_id   text                     NOT NULL,
  vote        text,
  selected    boolean                  DEFAULT false NOT NULL,
  created_at  timestamp with time zone DEFAULT now() NOT NULL,
  updated_at  timestamp with time zone DEFAULT now() NOT NULL
);

ALTER SEQUENCE public.recommendation_feedback_id_seq OWNED BY public.recommendation_feedback.id;

GRANT ALL ON SEQUENCE public.recommendation_feedback_id_seq TO anon;

GRANT ALL ON SEQUENCE public.recommendation_feedback_id_seq TO authenticated;

GRANT ALL ON SEQUENCE public.recommendation_feedback_id_seq TO service_role;

ALTER TABLE public.recommendation_feedback
  ADD CONSTRAINT recommendation_feedback_pkey PRIMARY KEY (id);

ALTER TABLE public.recommendation_feedback
  ADD CONSTRAINT recommendation_feedback_session_id_target_type_target_id_key UNIQUE (session_id, target_type, target_id);

GRANT ALL ON public.recommendation_feedback TO anon;

GRANT ALL ON public.recommendation_feedback TO authenticated;

GRANT ALL ON public.recommendation_feedback TO service_role;

CREATE INDEX recommendation_feedback_session_idx ON public.recommendation_feedback (session_id);
