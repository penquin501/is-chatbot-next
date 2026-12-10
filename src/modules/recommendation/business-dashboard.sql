-- Business Dashboard data foundation
--
-- Additive migration only:
--   - does not alter or delete existing tables
--   - does not store names, email addresses, phone numbers, or chat content
--   - keeps simulated/historical/live/verified evidence distinguishable
--
-- Run this file in the same PostgreSQL database as chat_sessions.
-- The application should write events through the trusted backend role.

create table if not exists public.business_dashboard_events (
  id                    bigserial primary key,
  event_key             text unique,
  session_id            text,
  cycle_id              text,
  vehicle_id            text,
  search_id             text,
  event_type            text not null check (event_type in (
    'recommendation_presented',
    'vehicle_viewed',
    'vehicle_interested',
    'vehicle_uninterested',
    'booking_attempted',
    'booking_confirmed',
    'booking_cancelled',
    'booking_unavailable',
    'alternative_offered',
    'alternative_selected'
  )),
  occurred_at           timestamptz not null default now(),
  listed_price          numeric(14, 2) check (
    listed_price is null or listed_price >= 0
  ),
  sale_status_id        integer check (
    sale_status_id is null or sale_status_id between 1 and 8
  ),
  source                text not null default 'application' check (source in (
    'application', 'import', 'research_fixture'
  )),
  evidence_type         text not null default 'live' check (evidence_type in (
    'live', 'historical', 'simulated', 'estimated', 'verified'
  )),
  metadata              jsonb not null default '{}'::jsonb,
  created_at            timestamptz not null default now()
);

create index if not exists business_dashboard_events_funnel_idx
  on public.business_dashboard_events (event_type, occurred_at);

create index if not exists business_dashboard_events_vehicle_idx
  on public.business_dashboard_events (vehicle_id, occurred_at);

create index if not exists business_dashboard_events_session_idx
  on public.business_dashboard_events (session_id, cycle_id, occurred_at);

create table if not exists public.business_inventory_snapshots (
  id                    bigserial primary key,
  vehicle_id            text not null,
  captured_at           timestamptz not null default now(),
  sale_status_id        integer check (
    sale_status_id is null or sale_status_id between 1 and 8
  ),
  available_for_booking boolean not null,
  listed_price          numeric(14, 2) check (
    listed_price is null or listed_price >= 0
  ),
  currency              text not null default 'THB',
  brand                 text,
  model                 text,
  body_type             text,
  source                text not null default 'inventory_api' check (source in (
    'inventory_api', 'import', 'research_fixture'
  )),
  evidence_type         text not null default 'live' check (evidence_type in (
    'live', 'historical', 'simulated', 'estimated', 'verified'
  )),
  source_record_id      text,
  metadata              jsonb not null default '{}'::jsonb,
  created_at            timestamptz not null default now()
);

create index if not exists business_inventory_snapshots_vehicle_idx
  on public.business_inventory_snapshots (vehicle_id, captured_at desc);

create index if not exists business_inventory_snapshots_price_idx
  on public.business_inventory_snapshots (listed_price, captured_at desc);

create table if not exists public.business_sale_outcomes (
  id                    bigserial primary key,
  vehicle_id            text not null,
  session_id            text,
  outcome_type          text not null check (outcome_type in (
    'vehicle_sold', 'vehicle_not_sold', 'purchase_verified'
  )),
  outcome_at             timestamptz,
  sale_price            numeric(14, 2) check (
    sale_price is null or sale_price >= 0
  ),
  currency              text not null default 'THB',
  buyer_ref             text,
  external_booking_id   text,
  source                text not null check (source in (
    'dealer_system', 'inventory_api', 'manual_verification', 'research_fixture'
  )),
  evidence_type         text not null check (evidence_type in (
    'live', 'historical', 'simulated', 'estimated', 'verified'
  )),
  evidence_ref          text,
  notes                 text,
  created_at            timestamptz not null default now(),
  check (outcome_type <> 'vehicle_sold' or outcome_at is not null),
  check (outcome_type <> 'purchase_verified' or buyer_ref is not null)
);

create index if not exists business_sale_outcomes_vehicle_idx
  on public.business_sale_outcomes (vehicle_id, outcome_at desc);

create index if not exists business_sale_outcomes_session_idx
  on public.business_sale_outcomes (session_id, outcome_at desc);

create unique index if not exists business_sale_outcomes_check_idx
  on public.business_sale_outcomes (vehicle_id, evidence_ref)
  where evidence_ref is not null;

create table if not exists public.business_cost_records (
  id                    bigserial primary key,
  cost_type             text not null check (cost_type in (
    'model_inference', 'infrastructure', 'integration', 'operation', 'other'
  )),
  occurred_at           timestamptz not null default now(),
  amount                numeric(16, 6) not null check (amount >= 0),
  currency              text not null default 'THB',
  session_id            text,
  model_run_id          uuid,
  source                text not null check (source in (
    'model_run_metrics', 'provider_invoice', 'manual_entry', 'research_fixture'
  )),
  evidence_type         text not null check (evidence_type in (
    'live', 'historical', 'simulated', 'estimated', 'verified'
  )),
  metadata              jsonb not null default '{}'::jsonb,
  created_at            timestamptz not null default now()
);

create index if not exists business_cost_records_period_idx
  on public.business_cost_records (occurred_at, cost_type);

create index if not exists business_cost_records_model_run_idx
  on public.business_cost_records (model_run_id);

create unique index if not exists business_cost_records_model_run_unique_idx
  on public.business_cost_records (model_run_id)
  where model_run_id is not null;

create table if not exists public.business_baselines (
  id                    bigserial primary key,
  baseline_type         text not null check (baseline_type in (
    'human_process', 'previous_period', 'approved_target', 'segment'
  )),
  metric_name           text not null,
  period_start          timestamptz not null,
  period_end            timestamptz not null,
  value                 numeric(16, 6) not null check (value >= 0),
  unit                  text not null,
  source                text not null,
  evidence_type         text not null check (evidence_type in (
    'live', 'historical', 'verified'
  )),
  notes                 text,
  created_at            timestamptz not null default now(),
  check (period_start < period_end)
);

create index if not exists business_baselines_metric_idx
  on public.business_baselines (metric_name, period_start, period_end);

create table if not exists public.business_evidence_claims (
  id                    bigserial primary key,
  claim_id              text not null unique,
  question              text not null,
  allowed_claim         text not null,
  status                text not null check (status in (
    'supported', 'insufficient', 'not_applicable'
  )),
  source_tables         text[] not null default '{}',
  missing_evidence      text[] not null default '{}',
  reviewed_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists public.business_governance_records (
  id                    bigserial primary key,
  record_type           text not null check (record_type in (
    'retention_policy', 'access_policy', 'maintenance_cost', 'backup', 'incident'
  )),
  effective_at           timestamptz not null,
  owner                  text not null,
  status                 text not null check (status in ('planned', 'active', 'closed')),
  details                jsonb not null default '{}'::jsonb,
  created_at             timestamptz not null default now()
);

alter table public.business_baselines enable row level security;
alter table public.business_evidence_claims enable row level security;
alter table public.business_governance_records enable row level security;

create table if not exists public.business_evidence_snapshots (
  id                    bigserial primary key,
  snapshot_key          text not null unique,
  metric_name           text not null,
  question_id           text not null,
  period_start          timestamptz not null,
  period_end            timestamptz not null,
  metric_value          numeric(20, 8),
  formula               text not null,
  denominator            text not null,
  source_tables         text[] not null default '{}',
  evidence_type         text[] not null default '{}',
  record_count          integer not null default 0 check (record_count >= 0),
  query_version         text not null,
  payload               jsonb not null default '{}'::jsonb,
  created_at             timestamptz not null default now()
);

create index if not exists business_evidence_snapshots_question_idx
  on public.business_evidence_snapshots (question_id, period_start, period_end);

create table if not exists public.business_evidence_audit_log (
  id                    bigserial primary key,
  snapshot_id           bigint references public.business_evidence_snapshots(id) on delete set null,
  action                text not null check (action in ('created', 'reviewed', 'exported')),
  actor_type            text not null check (actor_type in ('system', 'user', 'researcher')),
  actor_ref             text,
  protocol_version      text not null,
  occurred_at           timestamptz not null default now(),
  metadata              jsonb not null default '{}'::jsonb
);

create index if not exists business_evidence_audit_snapshot_idx
  on public.business_evidence_audit_log (snapshot_id, occurred_at desc);

alter table public.business_evidence_snapshots enable row level security;
alter table public.business_evidence_audit_log enable row level security;

-- Keep these operational tables backend-only, consistent with model_run_metrics.
alter table public.business_dashboard_events enable row level security;
alter table public.business_inventory_snapshots enable row level security;
alter table public.business_sale_outcomes enable row level security;
alter table public.business_cost_records enable row level security;

-- Intentionally no browser anon/authenticated policies are created.
-- Aggregates should be exposed through a trusted backend/API layer only.
