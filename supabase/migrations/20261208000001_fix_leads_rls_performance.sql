-- Fix slow / timing-out leads queries (Postgres error 57014: canceling statement
-- due to statement timeout) on the dialer + lead navigation queries.
--
-- Two compounding causes:
--   1. public.get_auth_user_role() was defined without STABLE, so Postgres treats
--      it as VOLATILE and cannot cache it. Every RLS policy that calls it (the
--      leads SELECT policy calls it 5x) then re-runs
--      "SELECT role FROM public.users WHERE id = auth.uid()" once per row.
--      On a ~159k row leads table this alone blows the statement timeout.
--   2. No index supported the dialer's filter + ORDER BY, so the query scanned /
--      sorted a large candidate set and applied RLS to every row it touched.
--
-- NOTE: uses ALTER FUNCTION (not CREATE OR REPLACE) because the live function's
-- return type differs from the original migration, which makes REPLACE fail with
-- error 42P13 "cannot change return type of existing function". ALTER also leaves
-- dependent RLS policies intact (DROPs would not).

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'get_auth_user_role'
  ) THEN
    ALTER FUNCTION public.get_auth_user_role() STABLE;
  END IF;
END $$;

-- Supports: WHERE is_in_pack = false AND being_dialed_by IS NULL
--           ORDER BY last_dialed_at ASC NULLS FIRST, created_at DESC, id DESC
CREATE INDEX IF NOT EXISTS idx_leads_dialer_queue
  ON public.leads (last_dialed_at ASC NULLS FIRST, created_at DESC, id DESC)
  WHERE is_in_pack = false AND being_dialed_by IS NULL;
