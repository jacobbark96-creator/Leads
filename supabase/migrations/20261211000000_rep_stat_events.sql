-- Migration: Track 'sat' and 'refunded' rep events for the daily rep stats report
-- Description: 'sat' and 'refunded' are not stored anywhere with a timestamp and a
--   rep attached, so the daily stats job cannot report them. This append-only log
--   records each occurrence so we can count per rep, per day.

CREATE TABLE IF NOT EXISTS public.rep_stat_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The rep the event is attributed to. NULL means the lead had no assigned rep,
    -- so the event isn't attributed to anyone in the report.
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    lead_id UUID REFERENCES public.leads(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL CHECK (event_type IN ('sat', 'refunded')),
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rep_stat_events_occurred_at ON public.rep_stat_events(occurred_at);
CREATE INDEX IF NOT EXISTS idx_rep_stat_events_user ON public.rep_stat_events(user_id);

-- Locked down: only the service role (used by the cron job) reads or writes this.
-- The triggers below insert via SECURITY DEFINER, so they are unaffected.
ALTER TABLE public.rep_stat_events ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- A purchase moving into 'sat' = one sat for the lead's assigned rep
-- ============================================================================
CREATE OR REPLACE FUNCTION public.log_rep_sat_event()
RETURNS TRIGGER AS $$
DECLARE
  v_user_id UUID;
BEGIN
  IF NEW.status = 'sat' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'sat') THEN
    SELECT assigned_to INTO v_user_id FROM public.leads WHERE id = NEW.lead_id;

    INSERT INTO public.rep_stat_events (user_id, lead_id, event_type)
    VALUES (v_user_id, NEW.lead_id, 'sat');
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS lead_purchase_sat_trigger ON public.lead_purchases;
CREATE TRIGGER lead_purchase_sat_trigger
  AFTER INSERT OR UPDATE ON public.lead_purchases
  FOR EACH ROW
  EXECUTE FUNCTION public.log_rep_sat_event();

-- ============================================================================
-- A lead moving into 'refunded' = one refund for its assigned rep
-- ============================================================================
CREATE OR REPLACE FUNCTION public.log_rep_refunded_event()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'refunded' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'refunded') THEN
    INSERT INTO public.rep_stat_events (user_id, lead_id, event_type)
    VALUES (NEW.assigned_to, NEW.id, 'refunded');
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS lead_refunded_trigger ON public.leads;
CREATE TRIGGER lead_refunded_trigger
  AFTER INSERT OR UPDATE ON public.leads
  FOR EACH ROW
  EXECUTE FUNCTION public.log_rep_refunded_event();
