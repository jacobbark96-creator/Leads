-- Contractor details "Team Notes" subscribes to postgres_changes on
-- public.contractor_notes, but the table was never added to the realtime
-- publication (only lead_notes was). Without this, a call/note written to a
-- contractor is not pushed to the open page — the rep has to reload to see it.
ALTER TABLE public.contractor_notes REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'contractor_notes'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.contractor_notes;
    END IF;
END $$;
