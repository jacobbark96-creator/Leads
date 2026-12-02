-- Granularity analytics: structured insight extracted from each note (rep note or
-- AI call summary) so the Stats > Granularity tab can aggregate objections, what
-- customers are saying, and receptive-but-unconverted leads.
--
-- One row per (note, topic). The note itself is flagged with insights_status so
-- the extractor cron only ever processes each note once.

ALTER TABLE public.lead_notes
  ADD COLUMN IF NOT EXISTS insights_status TEXT,
  ADD COLUMN IF NOT EXISTS insights_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS insights_receptive BOOLEAN,
  ADD COLUMN IF NOT EXISTS insights_next_step BOOLEAN;

-- Speeds up the "receptive but never converted" query (Stats > Granularity).
CREATE INDEX IF NOT EXISTS idx_lead_notes_insights_receptive
  ON public.lead_notes(lead_id)
  WHERE insights_receptive = true;

CREATE TABLE IF NOT EXISTS public.lead_note_insights (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    note_id UUID NOT NULL REFERENCES public.lead_notes(id) ON DELETE CASCADE,
    lead_id UUID,
    lead_type TEXT,
    rep_user_id UUID,
    source TEXT NOT NULL,               -- 'ai_summary' | 'rep_note'
    topic TEXT NOT NULL,                -- canonical, reusable label e.g. 'Price too high'
    category TEXT,                      -- Price / Timing / Authority / Trust / Competition / Financing / Technical / Interest / Logistics / Other
    raw_phrase TEXT,                    -- short quote the topic was derived from
    sentiment TEXT,                     -- positive | neutral | negative
    is_objection BOOLEAN DEFAULT false,
    is_receptive BOOLEAN DEFAULT false, -- customer showed genuine interest (note-level)
    has_next_step BOOLEAN DEFAULT false,-- a concrete next action was agreed (note-level)
    note_created_at TIMESTAMPTZ,
    extracted_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lead_note_insights_note ON public.lead_note_insights(note_id);
CREATE INDEX IF NOT EXISTS idx_lead_note_insights_lead ON public.lead_note_insights(lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_note_insights_topic ON public.lead_note_insights(topic);
CREATE INDEX IF NOT EXISTS idx_lead_note_insights_rep ON public.lead_note_insights(rep_user_id);
CREATE INDEX IF NOT EXISTS idx_lead_note_insights_note_created_at ON public.lead_note_insights(note_created_at DESC);

-- Speeds up the extractor cron, which scans for notes not yet analysed.
CREATE INDEX IF NOT EXISTS idx_lead_notes_insights_pending
  ON public.lead_notes(insights_status)
  WHERE insights_status IS NULL;

ALTER TABLE public.lead_note_insights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can view insights" ON public.lead_note_insights;
CREATE POLICY "Staff can view insights" ON public.lead_note_insights
  FOR SELECT USING (
    public.get_auth_user_role() IN ('sales', 'admin', 'super_admin', 'rep', 'growth_manager')
  );
