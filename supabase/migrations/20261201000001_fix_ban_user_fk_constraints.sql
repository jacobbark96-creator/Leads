-- Migration: Fix remaining foreign keys that block banning/deleting users
-- Description: ban_user_completely / delete_user_completely delete from auth.users,
--              which cascades to public.users. Several columns still referenced
--              auth.users(id) / public.users(id) with NO ACTION, so the delete
--              failed, e.g.:
--                update or delete on table "users" violates foreign key
--                constraint "files_uploader_id_fkey" on table "files"
--              Re-point those audit/assignment columns to ON DELETE SET NULL so
--              the row is kept but the user reference is cleared.

DO $$
DECLARE
    item RECORD;
    con  RECORD;
BEGIN
    FOR item IN
        SELECT * FROM (VALUES
            ('files',                'uploader_id',     'auth.users'),
            ('tasks',                'assignee_id',     'auth.users'),
            ('intranet_resources',   'created_by',      'auth.users'),
            ('company_news',         'created_by',      'auth.users'),
            ('magic_checkout_links', 'created_by',      'public.users'),
            ('press_posts',          'author_id',       'public.users'),
            ('leads',                'being_dialed_by', 'public.users')
        ) AS t(table_name, column_name, ref_table)
    LOOP
        -- Skip tables that don't exist in this environment.
        CONTINUE WHEN to_regclass('public.' || item.table_name) IS NULL;

        -- Skip if the column isn't present.
        CONTINUE WHEN NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = item.table_name
              AND column_name = item.column_name
        );

        -- Drop any existing single-column foreign key on this column.
        FOR con IN
            SELECT c.conname
            FROM pg_constraint c
            JOIN pg_class rel ON rel.oid = c.conrelid
            JOIN pg_namespace ns ON ns.oid = rel.relnamespace
            JOIN pg_attribute a ON a.attrelid = rel.oid AND a.attnum = ANY(c.conkey)
            WHERE ns.nspname = 'public'
              AND rel.relname = item.table_name
              AND c.contype = 'f'
              AND a.attname = item.column_name
        LOOP
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I;', item.table_name, con.conname);
        END LOOP;

        -- Re-create it allowing the referenced user to be deleted.
        EXECUTE format(
            'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s(id) ON DELETE SET NULL;',
            item.table_name,
            item.table_name || '_' || item.column_name || '_fkey',
            item.column_name,
            item.ref_table
        );
    END LOOP;
END $$;
