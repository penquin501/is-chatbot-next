-- Allow the provider registry to record Google Gemini model runs.
ALTER TABLE public.model_run_metrics
DROP CONSTRAINT IF EXISTS model_run_metrics_provider_check;

ALTER TABLE public.model_run_metrics
ADD CONSTRAINT model_run_metrics_provider_check
CHECK (
  provider = ANY (
    ARRAY[
      'openai'::text,
      'ollama'::text,
      'anthropic'::text,
      'openrouter'::text,
      'google'::text
    ]
  )
);
