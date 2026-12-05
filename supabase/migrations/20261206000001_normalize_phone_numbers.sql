-- Normalize phone numbers on write so matching (e.g. inbound SMS) is fast and
-- reliable. Strips spaces, brackets, dashes and any other non-digit characters
-- while preserving a leading '+'.
--
-- This is applied via triggers on every table that stores a phone number, so
-- all write paths (forms, webhooks, imports, RPCs) get cleaned automatically.

CREATE OR REPLACE FUNCTION public.normalize_phone(p_value text)
RETURNS text AS $$
DECLARE
  v_digits text;
BEGIN
  IF p_value IS NULL THEN
    RETURN NULL;
  END IF;

  -- Keep only digits.
  v_digits := regexp_replace(p_value, '[^0-9]', '', 'g');

  IF v_digits = '' THEN
    -- Return empty string rather than NULL so NOT NULL phone columns (e.g.
    -- leads.phone) don't reject the value. Empty strings never match a real
    -- phone number during lookups.
    RETURN '';
  END IF;

  -- Preserve a leading '+' if the original started with one.
  IF left(trim(p_value), 1) = '+' THEN
    RETURN '+' || v_digits;
  END IF;

  RETURN v_digits;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ---------------------------------------------------------------------------
-- leads
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_leads_phone()
RETURNS TRIGGER AS $$
BEGIN
  NEW.phone := public.normalize_phone(NEW.phone);
  NEW.secondary_phone := public.normalize_phone(NEW.secondary_phone);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_normalize_leads_phone ON public.leads;
CREATE TRIGGER trg_normalize_leads_phone
  BEFORE INSERT OR UPDATE OF phone, secondary_phone ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.normalize_leads_phone();

-- ---------------------------------------------------------------------------
-- users (twilio_number + phone)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_users_phone()
RETURNS TRIGGER AS $$
BEGIN
  NEW.twilio_number := public.normalize_phone(NEW.twilio_number);
  NEW.phone := public.normalize_phone(NEW.phone);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_normalize_users_phone ON public.users;
CREATE TRIGGER trg_normalize_users_phone
  BEFORE INSERT OR UPDATE OF twilio_number, phone ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.normalize_users_phone();

-- ---------------------------------------------------------------------------
-- contractors
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_contractors_phone()
RETURNS TRIGGER AS $$
BEGIN
  NEW.phone := public.normalize_phone(NEW.phone);
  NEW.secondary_phone := public.normalize_phone(NEW.secondary_phone);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_normalize_contractors_phone ON public.contractors;
CREATE TRIGGER trg_normalize_contractors_phone
  BEFORE INSERT OR UPDATE OF phone, secondary_phone ON public.contractors
  FOR EACH ROW EXECUTE FUNCTION public.normalize_contractors_phone();

-- ---------------------------------------------------------------------------
-- clients
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_clients_phone()
RETURNS TRIGGER AS $$
BEGIN
  NEW.phone := public.normalize_phone(NEW.phone);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_normalize_clients_phone ON public.clients;
CREATE TRIGGER trg_normalize_clients_phone
  BEFORE INSERT OR UPDATE OF phone ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.normalize_clients_phone();

-- ---------------------------------------------------------------------------
-- Backfill existing data (idempotent: re-running is a no-op once normalized).
-- ---------------------------------------------------------------------------
UPDATE public.leads
   SET phone = public.normalize_phone(phone),
       secondary_phone = public.normalize_phone(secondary_phone);

UPDATE public.users
   SET twilio_number = public.normalize_phone(twilio_number),
       phone = public.normalize_phone(phone);

UPDATE public.contractors
   SET phone = public.normalize_phone(phone),
       secondary_phone = public.normalize_phone(secondary_phone);

UPDATE public.clients
   SET phone = public.normalize_phone(phone);
