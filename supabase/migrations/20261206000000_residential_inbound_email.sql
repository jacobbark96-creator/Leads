-- Inbound form emails become residential leads.
-- Store the originating Resend email id so webhook retries can't create dupes.

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS source_email_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS leads_source_email_id_key
  ON public.leads (source_email_id)
  WHERE source_email_id IS NOT NULL;
