CREATE TABLE public.research_evidence_records (
  id                bigint GENERATED ALWAYS AS IDENTITY,
  rc_id             text                     NOT NULL,
  metric_name       text                     NOT NULL,
  evidence_type     text                     NOT NULL,
  source_table      text                     NOT NULL,
  source_ref        text                     NOT NULL,
  value             jsonb                    NOT NULL,
  denominator       text,
  limitation        text                     NOT NULL,
  status            text                     NOT NULL,
  protocol_version  text                     NOT NULL,
  created_at        timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT research_evidence_records_pkey PRIMARY KEY (id),
  CONSTRAINT research_evidence_records_status_check
    CHECK (status = ANY (ARRAY['supported'::text, 'insufficient'::text, 'not_run'::text, 'not_applicable'::text])),
  CONSTRAINT research_evidence_records_unique_key
    UNIQUE (rc_id, metric_name, source_ref, protocol_version)
);

ALTER TABLE public.research_evidence_records ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.research_evidence_records TO anon;
GRANT ALL ON public.research_evidence_records TO authenticated;
GRANT ALL ON public.research_evidence_records TO service_role;

CREATE INDEX research_evidence_records_rc_metric_idx
  ON public.research_evidence_records (rc_id, metric_name, source_ref);

CREATE TABLE public.research_evidence_exports (
  id                bigint GENERATED ALWAYS AS IDENTITY,
  export_key        text                     NOT NULL,
  rc_ids            text[]                   NOT NULL,
  format            text                     NOT NULL,
  status            text                     NOT NULL,
  payload           jsonb                    NOT NULL,
  protocol_version  text                     NOT NULL,
  created_at        timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT research_evidence_exports_pkey PRIMARY KEY (id),
  CONSTRAINT research_evidence_exports_key UNIQUE (export_key),
  CONSTRAINT research_evidence_exports_format_check
    CHECK (format = ANY (ARRAY['json'::text, 'csv'::text])),
  CONSTRAINT research_evidence_exports_status_check
    CHECK (status = ANY (ARRAY['supported'::text, 'insufficient'::text]))
);

ALTER TABLE public.research_evidence_exports ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.research_evidence_exports TO anon;
GRANT ALL ON public.research_evidence_exports TO authenticated;
GRANT ALL ON public.research_evidence_exports TO service_role;

CREATE INDEX research_evidence_exports_created_at_idx
  ON public.research_evidence_exports (created_at DESC);
