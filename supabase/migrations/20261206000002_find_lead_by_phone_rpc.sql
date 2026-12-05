-- RPC to find a lead by phone number, bypassing PostgREST filter encoding issues.
-- Takes the last-N digits of an incoming number and returns the first matching
-- lead (by phone or secondary_phone).

CREATE OR REPLACE FUNCTION public.find_lead_by_phone(p_phone_digits text)
RETURNS TABLE (
  id UUID,
  name TEXT,
  user_id UUID
) AS $$
DECLARE
  v_suffix text;
BEGIN
  IF p_phone_digits IS NULL OR p_phone_digits = '' THEN
    RETURN;
  END IF;

  -- Use only digits, then take the last 10 for matching (UK numbers are 10
  -- digits after the country code).
  v_suffix := right(regexp_replace(p_phone_digits, '[^0-9]', '', 'g'), 10);

  IF v_suffix = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT l.id, l.name, l.assigned_to AS user_id
  FROM public.leads l
  WHERE l.phone ILIKE '%' || v_suffix || '%'
     OR l.secondary_phone ILIKE '%' || v_suffix || '%'
  LIMIT 1;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER;
