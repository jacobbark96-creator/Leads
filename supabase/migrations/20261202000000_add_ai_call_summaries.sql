-- AI notetaker: store a short AI-generated summary of each call directly on the
-- call note. The summary text is the durable artefact — it survives long after
-- the Twilio recording expires.

ALTER TABLE public.lead_notes
  ADD COLUMN IF NOT EXISTS ai_summary TEXT,
  ADD COLUMN IF NOT EXISTS ai_summary_status TEXT,
  ADD COLUMN IF NOT EXISTS ai_summary_at TIMESTAMPTZ;

ALTER TABLE public.contractor_notes
  ADD COLUMN IF NOT EXISTS ai_summary TEXT,
  ADD COLUMN IF NOT EXISTS ai_summary_status TEXT,
  ADD COLUMN IF NOT EXISTS ai_summary_at TIMESTAMPTZ;

-- Speeds up the summariser cron, which scans for call notes still awaiting a summary.
CREATE INDEX IF NOT EXISTS idx_lead_notes_ai_summary_pending
  ON public.lead_notes(ai_summary_status)
  WHERE ai_summary IS NULL;

CREATE INDEX IF NOT EXISTS idx_contractor_notes_ai_summary_pending
  ON public.contractor_notes(ai_summary_status)
  WHERE ai_summary IS NULL;
