-- WP4-T02: metadata-only model run metrics.
-- Run in the same Supabase/PostgreSQL database that owns chat_sessions.
-- No prompt, user message, model answer, API key or user_id is stored.

create table if not exists public.model_run_metrics (
  id bigserial primary key,
  run_id uuid not null unique,
  session_id uuid references public.chat_sessions(id) on delete set null,
  experiment_id text,
  role text not null check (role in ('intent', 'profile', 'sales', 'advisor')),
  provider text not null check (
    provider in ('openai', 'ollama', 'anthropic', 'openrouter')
  ),
  model text not null,
  started_at timestamptz not null,
  latency_ms integer not null check (latency_ms >= 0),
  status text not null check (status in ('success', 'error', 'blocked')),
  fallback_used boolean not null default false,
  input_tokens bigint check (input_tokens is null or input_tokens >= 0),
  output_tokens bigint check (output_tokens is null or output_tokens >= 0),
  total_tokens bigint check (total_tokens is null or total_tokens >= 0),
  estimated_cost_usd numeric(16, 8) check (
    estimated_cost_usd is null or estimated_cost_usd >= 0
  ),
  estimated_cost_thb numeric(16, 6) check (
    estimated_cost_thb is null or estimated_cost_thb >= 0
  ),
  pricing_version text,
  exchange_rate_version text,
  error_code text,
  created_at timestamptz not null default now()
);

create index if not exists model_run_metrics_session_idx
  on public.model_run_metrics (session_id, created_at);

create index if not exists model_run_metrics_experiment_idx
  on public.model_run_metrics (experiment_id, created_at);

alter table public.model_run_metrics enable row level security;

-- Intentionally create no client policy. Browser anon/authenticated roles must
-- not read or write operational metrics. The trusted backend PostgreSQL role
-- used by PG_* performs inserts and aggregate exports.
