-- Migration: SEO Client Dashboards
-- Description: Password-gated, per-client public SEO dashboards (custom link + password),
--              linked analytics/ad API keys, stored metrics + keywords, and per-client
--              realtime broadcasts so clients see data update live.

-- Ensure pgcrypto is available for password hashing (bcrypt)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Clients (each row = one custom link, e.g. /closecooper)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_clients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    company_name TEXT,
    contact_email TEXT,
    website TEXT,
    password_hash TEXT NOT NULL,
    logo_url TEXT,
    accent_color TEXT DEFAULT '#2563eb',
    -- Token used by the data ingest endpoint (and future API sync jobs)
    ingest_token TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT seo_clients_slug_format CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$')
);

-- ---------------------------------------------------------------------------
-- 2. Integrations (linked API keys, e.g. GA4, Google Ads, Meta, Search Console)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    provider TEXT NOT NULL, -- ga4 | google_ads | meta | search_console
    label TEXT,
    credentials JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'disconnected', -- disconnected | connected | error
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, provider)
);

-- ---------------------------------------------------------------------------
-- 3. Daily metrics (traffic / spend / conversions over time)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_metrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    metric_date DATE NOT NULL,
    provider TEXT NOT NULL DEFAULT 'aggregate',
    impressions BIGINT NOT NULL DEFAULT 0,
    clicks BIGINT NOT NULL DEFAULT 0,
    sessions BIGINT NOT NULL DEFAULT 0,
    conversions NUMERIC NOT NULL DEFAULT 0,
    spend NUMERIC NOT NULL DEFAULT 0,
    revenue NUMERIC NOT NULL DEFAULT 0,
    avg_position NUMERIC,
    extra JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, metric_date, provider)
);
CREATE INDEX IF NOT EXISTS idx_seo_metrics_client_date ON public.seo_metrics(seo_client_id, metric_date DESC);

-- ---------------------------------------------------------------------------
-- 4. Keywords (rank tracking)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_keywords (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    keyword TEXT NOT NULL,
    search_volume INTEGER NOT NULL DEFAULT 0,
    position INTEGER,
    previous_position INTEGER,
    url TEXT,
    country TEXT DEFAULT 'GB',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, keyword)
);
CREATE INDEX IF NOT EXISTS idx_seo_keywords_client ON public.seo_keywords(seo_client_id);

-- ---------------------------------------------------------------------------
-- RLS: locked down. All reads/writes go through the service role or RPCs.
-- ---------------------------------------------------------------------------
ALTER TABLE public.seo_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_keywords ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seo_touch_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_seo_clients_touch ON public.seo_clients;
CREATE TRIGGER trg_seo_clients_touch BEFORE UPDATE ON public.seo_clients
    FOR EACH ROW EXECUTE FUNCTION public.seo_touch_updated_at();

DROP TRIGGER IF EXISTS trg_seo_integrations_touch ON public.seo_integrations;
CREATE TRIGGER trg_seo_integrations_touch BEFORE UPDATE ON public.seo_integrations
    FOR EACH ROW EXECUTE FUNCTION public.seo_touch_updated_at();

DROP TRIGGER IF EXISTS trg_seo_metrics_touch ON public.seo_metrics;
CREATE TRIGGER trg_seo_metrics_touch BEFORE UPDATE ON public.seo_metrics
    FOR EACH ROW EXECUTE FUNCTION public.seo_touch_updated_at();

DROP TRIGGER IF EXISTS trg_seo_keywords_touch ON public.seo_keywords;
CREATE TRIGGER trg_seo_keywords_touch BEFORE UPDATE ON public.seo_keywords
    FOR EACH ROW EXECUTE FUNCTION public.seo_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Password verification (bcrypt via pgcrypto). Returns the client only on match.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seo_verify_password(p_slug TEXT, p_password TEXT)
RETURNS TABLE (id UUID, slug TEXT, name TEXT, company_name TEXT, contact_email TEXT, website TEXT, logo_url TEXT, accent_color TEXT)
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    RETURN QUERY
    SELECT c.id, c.slug, c.name, c.company_name, c.contact_email, c.website, c.logo_url, c.accent_color
    FROM public.seo_clients c
    WHERE c.slug = p_slug
      AND c.is_active = true
      AND c.password_hash = crypt(p_password, c.password_hash);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.seo_set_password(p_client_id UUID, p_password TEXT)
RETURNS VOID
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
    UPDATE public.seo_clients
    SET password_hash = crypt(p_password, gen_salt('bf'))
    WHERE id = p_client_id;
END;
$$ LANGUAGE plpgsql;

-- Only the service role (server-side API) may execute these.
REVOKE ALL ON FUNCTION public.seo_verify_password(TEXT, TEXT) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.seo_set_password(UUID, TEXT) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seo_verify_password(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.seo_set_password(UUID, TEXT) TO service_role;

-- ---------------------------------------------------------------------------
-- Realtime: broadcast row changes to a per-client channel ("seo:<client_id>")
-- so the public dashboard can update live without exposing table data via RLS.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seo_broadcast_change() RETURNS trigger
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_client UUID;
BEGIN
    v_client := COALESCE(NEW.seo_client_id, OLD.seo_client_id);

    -- Never let a realtime/broadcast failure break the underlying write.
    BEGIN
        PERFORM realtime.broadcast_changes(
            'seo:' || v_client::text,
            'change',
            TG_OP,
            TG_TABLE_NAME,
            TG_TABLE_SCHEMA,
            NEW,
            OLD
        );
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'seo_broadcast_change failed: %', SQLERRM;
    END;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_seo_metrics_broadcast ON public.seo_metrics;
CREATE TRIGGER trg_seo_metrics_broadcast AFTER INSERT OR UPDATE OR DELETE ON public.seo_metrics
    FOR EACH ROW EXECUTE FUNCTION public.seo_broadcast_change();

DROP TRIGGER IF EXISTS trg_seo_keywords_broadcast ON public.seo_keywords;
CREATE TRIGGER trg_seo_keywords_broadcast AFTER INSERT OR UPDATE OR DELETE ON public.seo_keywords
    FOR EACH ROW EXECUTE FUNCTION public.seo_broadcast_change();

DROP TRIGGER IF EXISTS trg_seo_integrations_broadcast ON public.seo_integrations;
CREATE TRIGGER trg_seo_integrations_broadcast AFTER INSERT OR UPDATE OR DELETE ON public.seo_integrations
    FOR EACH ROW EXECUTE FUNCTION public.seo_broadcast_change();

-- ---------------------------------------------------------------------------
-- Seed the first dashboard: /closecooper (password: Admin123)
-- ---------------------------------------------------------------------------
INSERT INTO public.seo_clients (slug, name, company_name, contact_email, website, password_hash, accent_color)
SELECT 'closecooper', 'Close & Cooper', 'Close & Cooper Ltd', 'hello@closecooper.co.uk', 'https://closecooper.co.uk', crypt('Admin123', gen_salt('bf')), '#2563eb'
WHERE NOT EXISTS (SELECT 1 FROM public.seo_clients WHERE slug = 'closecooper');
