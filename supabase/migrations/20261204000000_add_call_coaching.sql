-- Improvement Centre: per-call coaching written alongside the AI call summary,
-- plus a cached rep-level coaching summary that rolls many calls into a single
-- feedback view for the Coach tab.

ALTER TABLE public.lead_notes
  ADD COLUMN IF NOT EXISTS coaching_summary TEXT,
  ADD COLUMN IF NOT EXISTS coaching_status TEXT,
  ADD COLUMN IF NOT EXISTS coaching_at TIMESTAMPTZ;

-- Speeds up the coaching backfill (call notes that have a summary but no
-- coaching yet).
CREATE INDEX IF NOT EXISTS idx_lead_notes_coaching_pending
  ON public.lead_notes(coaching_status)
  WHERE coaching_summary IS NULL;

-- One cached coaching summary per rep. Regenerated on demand (see
-- /api/coaching/rep-summary) from that rep's recent per-call coaching.
CREATE TABLE IF NOT EXISTS public.rep_coaching_summaries (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    period_days INTEGER NOT NULL DEFAULT 30,
    summary TEXT,
    call_count INTEGER NOT NULL DEFAULT 0,
    status TEXT,
    generated_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.rep_coaching_summaries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can view rep coaching" ON public.rep_coaching_summaries;
CREATE POLICY "Staff can view rep coaching" ON public.rep_coaching_summaries
  FOR SELECT USING (
    public.get_auth_user_role() IN ('sales', 'admin', 'super_admin', 'rep', 'growth_manager')
  );
