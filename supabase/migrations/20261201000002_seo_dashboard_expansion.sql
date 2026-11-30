-- Migration: SEO Client Dashboards — expansion
-- Description: Adds the data behind the premium client dashboards:
--   * local grid rank tracking (Local Falcon style)   -> seo_grid_rankings
--   * Google Business Profile insights                 -> seo_gbp_insights
--   * backlinks + referring domains                    -> seo_backlinks
--   * domain authority / authority trend               -> seo_domain_metrics
--   * content / published-articles log                 -> seo_content_log
--   * goal / conversion funnel                         -> seo_funnel
--   * lead-source attribution                          -> seo_lead_sources
--   * competitor visibility share                      -> seo_competitors
--   * GA4 realtime snapshot (fallback cache)           -> seo_realtime
-- Also adds white-label report settings to seo_clients.

-- Ensure pgcrypto (already created by the base migration, kept for safety).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Report / white-label settings on seo_clients
-- ---------------------------------------------------------------------------
ALTER TABLE public.seo_clients
    ADD COLUMN IF NOT EXISTS report_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS report_frequency TEXT NOT NULL DEFAULT 'monthly',
    ADD COLUMN IF NOT EXISTS report_recipients TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS white_label_name TEXT,
    ADD COLUMN IF NOT EXISTS white_label_tagline TEXT,
    ADD COLUMN IF NOT EXISTS report_last_sent_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- 2. Local grid rankings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_grid_rankings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    keyword TEXT NOT NULL,
    row_index INTEGER NOT NULL DEFAULT 0,
    col_index INTEGER NOT NULL DEFAULT 0,
    lat NUMERIC,
    lng NUMERIC,
    grid_size INTEGER NOT NULL DEFAULT 5,
    position INTEGER,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    extra JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, keyword, row_index, col_index)
);
CREATE INDEX IF NOT EXISTS idx_seo_grid_client ON public.seo_grid_rankings(seo_client_id, keyword);

-- ---------------------------------------------------------------------------
-- 3. Google Business Profile insights (daily)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_gbp_insights (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    metric_date DATE NOT NULL,
    views BIGINT NOT NULL DEFAULT 0,
    searches BIGINT NOT NULL DEFAULT 0,
    calls BIGINT NOT NULL DEFAULT 0,
    direction_requests BIGINT NOT NULL DEFAULT 0,
    website_clicks BIGINT NOT NULL DEFAULT 0,
    photo_views BIGINT NOT NULL DEFAULT 0,
    messages BIGINT NOT NULL DEFAULT 0,
    bookings BIGINT NOT NULL DEFAULT 0,
    avg_rating NUMERIC,
    review_count INTEGER NOT NULL DEFAULT 0,
    extra JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, metric_date)
);
CREATE INDEX IF NOT EXISTS idx_seo_gbp_client_date ON public.seo_gbp_insights(seo_client_id, metric_date DESC);

-- ---------------------------------------------------------------------------
-- 4. Backlinks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_backlinks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    source_url TEXT NOT NULL,
    source_domain TEXT NOT NULL,
    target_url TEXT,
    anchor_text TEXT,
    domain_authority INTEGER,
    page_authority INTEGER,
    spam_score INTEGER,
    link_type TEXT NOT NULL DEFAULT 'follow',
    first_seen TIMESTAMPTZ,
    last_seen TIMESTAMPTZ,
    is_live BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, source_url)
);
CREATE INDEX IF NOT EXISTS idx_seo_backlinks_client ON public.seo_backlinks(seo_client_id);

-- ---------------------------------------------------------------------------
-- 5. Domain authority / authority trend
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_domain_metrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    metric_date DATE NOT NULL,
    domain_authority NUMERIC,
    referring_domains INTEGER,
    backlinks_count INTEGER,
    spam_score NUMERIC,
    organic_keywords INTEGER,
    organic_traffic BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, metric_date)
);
CREATE INDEX IF NOT EXISTS idx_seo_domain_client_date ON public.seo_domain_metrics(seo_client_id, metric_date DESC);

-- ---------------------------------------------------------------------------
-- 6. Content / published articles log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_content_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    url TEXT,
    content_type TEXT NOT NULL DEFAULT 'article',
    target_keyword TEXT,
    word_count INTEGER,
    status TEXT NOT NULL DEFAULT 'published',
    author TEXT,
    published_at DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, title)
);
CREATE INDEX IF NOT EXISTS idx_seo_content_client ON public.seo_content_log(seo_client_id, published_at DESC);

-- ---------------------------------------------------------------------------
-- 7. Goal / conversion funnel (snapshot per stage)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_funnel (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    stage TEXT NOT NULL,
    step_order INTEGER NOT NULL DEFAULT 0,
    value BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, stage)
);

-- ---------------------------------------------------------------------------
-- 8. Lead-source attribution
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_lead_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    medium TEXT,
    sessions BIGINT NOT NULL DEFAULT 0,
    conversions NUMERIC NOT NULL DEFAULT 0,
    leads BIGINT NOT NULL DEFAULT 0,
    revenue NUMERIC NOT NULL DEFAULT 0,
    period_start DATE,
    period_end DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, source, medium)
);

-- ---------------------------------------------------------------------------
-- 9. Competitor visibility share
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_competitors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seo_client_id UUID NOT NULL REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    name TEXT,
    visibility_share NUMERIC NOT NULL DEFAULT 0,
    avg_position NUMERIC,
    keyword_overlap INTEGER,
    is_client BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (seo_client_id, domain)
);

-- ---------------------------------------------------------------------------
-- 10. Realtime snapshot (GA4 fallback / manual override)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_realtime (
    seo_client_id UUID PRIMARY KEY REFERENCES public.seo_clients(id) ON DELETE CASCADE,
    active_users INTEGER NOT NULL DEFAULT 0,
    top_pages JSONB NOT NULL DEFAULT '[]'::jsonb,
    source TEXT NOT NULL DEFAULT 'ga4',
    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- RLS: locked down (service role / RPC only)
-- ---------------------------------------------------------------------------
ALTER TABLE public.seo_grid_rankings  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_gbp_insights   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_backlinks      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_domain_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_content_log    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_funnel         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_lead_sources   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_competitors    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seo_realtime       ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- updated_at maintenance + realtime broadcast (reuse base functions)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'seo_grid_rankings', 'seo_gbp_insights', 'seo_backlinks', 'seo_domain_metrics',
        'seo_content_log', 'seo_funnel', 'seo_lead_sources', 'seo_competitors', 'seo_realtime'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_touch ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%s_touch BEFORE UPDATE ON public.%I
             FOR EACH ROW EXECUTE FUNCTION public.seo_touch_updated_at();', tbl, tbl);

        EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_broadcast ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%s_broadcast AFTER INSERT OR UPDATE OR DELETE ON public.%I
             FOR EACH ROW EXECUTE FUNCTION public.seo_broadcast_change();', tbl, tbl);
    END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Seed / refresh the first dashboard: /closecooper (Closecooper Renewables)
-- Password: Admin123
-- ---------------------------------------------------------------------------
INSERT INTO public.seo_clients
    (slug, name, company_name, contact_email, website, password_hash, accent_color,
     white_label_name, white_label_tagline, report_enabled, report_frequency, report_recipients)
SELECT
    'closecooper', 'Closecooper Renewables', 'Closecooper Renewables Ltd',
    'paul@cc-renewables.co.uk', 'https://cc-renewables.co.uk',
    crypt('Admin123', gen_salt('bf')), '#0ea5e9',
    'Closecooper Renewables', 'Renewable energy performance report',
    true, 'monthly', ARRAY['paul@cc-renewables.co.uk']::text[]
WHERE NOT EXISTS (SELECT 1 FROM public.seo_clients WHERE slug = 'closecooper');

-- If it already existed, bring the contact / white-label details up to date.
UPDATE public.seo_clients
SET name = 'Closecooper Renewables',
    company_name = 'Closecooper Renewables Ltd',
    contact_email = 'paul@cc-renewables.co.uk',
    website = 'https://cc-renewables.co.uk',
    white_label_name = COALESCE(NULLIF(white_label_name, ''), 'Closecooper Renewables'),
    white_label_tagline = COALESCE(NULLIF(white_label_tagline, ''), 'Renewable energy performance report'),
    report_recipients = CASE
        WHEN report_recipients IS NULL OR array_length(report_recipients, 1) IS NULL
        THEN ARRAY['paul@cc-renewables.co.uk']::text[]
        ELSE report_recipients
    END
WHERE slug = 'closecooper';
