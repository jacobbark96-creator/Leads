-- Residential lead SMS
-- 1) Editable SMS templates (plain text), 2) sender config, 3) outbound logging,
-- 4) automation trigger that texts a brand-new residential lead from the company number.

-- ---------------------------------------------------------------------------
-- 1. SMS templates (plain text - distinct from the rich HTML email_templates)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sms_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'residential_welcome',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.sms_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can read sms templates" ON public.sms_templates;
CREATE POLICY "Staff can read sms templates" ON public.sms_templates
  FOR SELECT USING (public.get_auth_user_role() IN ('sales', 'admin', 'super_admin', 'rep', 'growth_manager'));

DROP POLICY IF EXISTS "Admins can manage sms templates" ON public.sms_templates;
CREATE POLICY "Admins can manage sms templates" ON public.sms_templates
  FOR ALL USING (public.get_auth_user_role() IN ('admin', 'super_admin'));

-- Seed a sensible default so the feature works out of the box.
INSERT INTO public.sms_templates (name, body, type)
SELECT
  'Residential Welcome',
  'Hi {first_name}, thanks for your enquiry with Open Energy Services. One of our advisors will call you shortly. If you''d like to speak sooner, just reply to this text. To opt out, reply STOP.',
  'residential_welcome'
WHERE NOT EXISTS (SELECT 1 FROM public.sms_templates WHERE type = 'residential_welcome');

-- ---------------------------------------------------------------------------
-- 2. Sender + automation config
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (key, value) VALUES
  ('residential_autotext_enabled', 'true'),
  ('residential_sms_template_id', ''),
  ('company_sms_number', '+447429909621')
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2b. Internal settings (base URL + shared webhook secret)
--
-- NOTE: Supabase's `postgres` role cannot set custom `app.settings.*` GUCs
-- (that needs superuser), so the trigger below reads its config from this
-- table instead. The table has RLS enabled with NO policies, which means only
-- the service_role (bypasses RLS) and the table owner (the SECURITY DEFINER
-- trigger) can read it - normal app users cannot.
--
-- Set the secret after applying this migration (use the SAME value as the
-- INTERNAL_API_SECRET env var in Cloudflare Pages):
--   insert into public.internal_settings (key, value)
--   values ('internal_api_secret', 'your-secret-here')
--   on conflict (key) do update set value = excluded.value, updated_at = now();
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.internal_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.internal_settings ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. Thread SMS to the lead + idempotency marker on the lead
-- ---------------------------------------------------------------------------
ALTER TABLE public.sms_messages ADD COLUMN IF NOT EXISTS lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS residential_sms_sent_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- 4. Trigger: brand-new residential lead -> ask the app to send the welcome text
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.notify_residential_lead_sms()
RETURNS TRIGGER AS $$
DECLARE
  app_url TEXT;
  internal_secret TEXT;
BEGIN
  IF NEW.building_type = 'Residential'
     AND COALESCE(NEW.phone, '') <> ''
     AND NEW.residential_sms_sent_at IS NULL THEN

    SELECT value INTO app_url FROM public.internal_settings WHERE key = 'app_base_url';
    app_url := COALESCE(app_url, 'https://openlead.co.uk');

    SELECT value INTO internal_secret FROM public.internal_settings WHERE key = 'internal_api_secret';
    internal_secret := COALESCE(internal_secret, '');

    PERFORM net.http_post(
      url := app_url || '/api/internal/residential-sms',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-internal-secret', internal_secret
      ),
      body := jsonb_build_object('leadId', NEW.id)
    );
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS residential_sms_trigger ON public.leads;
CREATE TRIGGER residential_sms_trigger
  AFTER INSERT ON public.leads
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_residential_lead_sms();
