CREATE TABLE IF NOT EXISTS public.codal_amendments (
  id text PRIMARY KEY,
  pdf_file_id text NOT NULL,
  provision_key text NOT NULL,
  alt_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
  provision_label text NOT NULL,
  rule_context text,
  page integer NOT NULL DEFAULT 1,
  anchor_rects jsonb NOT NULL DEFAULT '[]'::jsonb,
  amended_text text NOT NULL,
  amendment_source text,
  overview_notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  phrases jsonb NOT NULL DEFAULT '[]'::jsonb,
  dim_old_text boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_codal_amendments_pdf ON public.codal_amendments (pdf_file_id);
