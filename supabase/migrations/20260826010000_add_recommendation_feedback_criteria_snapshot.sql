ALTER TABLE public.recommendation_feedback
  ADD COLUMN IF NOT EXISTS criteria_snapshot jsonb;

COMMENT ON COLUMN public.recommendation_feedback.criteria_snapshot IS
  'Server-derived criteria and result-count snapshot for search-level feedback events.';
