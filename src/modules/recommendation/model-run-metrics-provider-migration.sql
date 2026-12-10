-- WP5-T03 Step 2A: allow the two approved experimental providers.
-- This migration changes metadata validation only; it does not expose RLS data.

alter table public.model_run_metrics
  drop constraint if exists model_run_metrics_provider_check;

alter table public.model_run_metrics
  add constraint model_run_metrics_provider_check
  check (provider in ('openai', 'ollama', 'anthropic', 'openrouter'));
