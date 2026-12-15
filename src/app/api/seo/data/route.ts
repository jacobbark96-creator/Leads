import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { seoCookieName, verifySeoToken } from '@/lib/seoAuth';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// GET /api/seo/data?slug=closecooper
// Returns the full dashboard payload. Requires a valid session cookie for the slug.
// Note: integration credentials are never returned to the browser.
// Queries are resilient: if a table doesn't exist yet (migration not applied)
// the Supabase client returns an error and we simply fall back to an empty list.
export async function GET(req: NextRequest) {
  try {
    const slug = req.nextUrl.searchParams.get('slug')?.toLowerCase();
    if (!slug) {
      return NextResponse.json({ error: 'Missing slug' }, { status: 400 });
    }

    const clientId = await verifySeoToken(req.cookies.get(seoCookieName(slug))?.value);
    if (!clientId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: client } = await supabaseAdmin
      .from('seo_clients')
      .select('id, slug, name, company_name, contact_email, website, logo_url, accent_color, white_label_name, white_label_tagline')
      .eq('id', clientId)
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle();

    if (!client) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const since = new Date(Date.now() - 89 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const [
      metricsRes, keywordsRes, integrationsRes, gridRes, gbpRes, backlinksRes,
      domainRes, contentRes, funnelRes, leadSourcesRes, competitorsRes, realtimeRes,
    ] = await Promise.all([
      supabaseAdmin
        .from('seo_metrics')
        .select('metric_date, provider, impressions, clicks, sessions, conversions, spend, revenue, avg_position')
        .eq('seo_client_id', client.id)
        .gte('metric_date', since)
        .order('metric_date', { ascending: true }),
      supabaseAdmin
        .from('seo_keywords')
        .select('id, keyword, search_volume, position, previous_position, url, country, updated_at')
        .eq('seo_client_id', client.id)
        .order('search_volume', { ascending: false }),
      supabaseAdmin
        .from('seo_integrations')
        .select('provider, label, status, last_synced_at, credentials')
        .eq('seo_client_id', client.id),
      supabaseAdmin
        .from('seo_grid_rankings')
        .select('keyword, row_index, col_index, lat, lng, grid_size, position, checked_at')
        .eq('seo_client_id', client.id),
      supabaseAdmin
        .from('seo_gbp_insights')
        .select('metric_date, views, searches, calls, direction_requests, website_clicks, photo_views, messages, bookings, avg_rating, review_count')
        .eq('seo_client_id', client.id)
        .gte('metric_date', since)
        .order('metric_date', { ascending: true }),
      supabaseAdmin
        .from('seo_backlinks')
        .select('source_domain, source_url, target_url, anchor_text, domain_authority, page_authority, spam_score, link_type, first_seen, last_seen, is_live')
        .eq('seo_client_id', client.id)
        .order('domain_authority', { ascending: false })
        .limit(100),
      supabaseAdmin
        .from('seo_domain_metrics')
        .select('metric_date, domain_authority, referring_domains, backlinks_count, spam_score, organic_keywords, organic_traffic')
        .eq('seo_client_id', client.id)
        .gte('metric_date', since)
        .order('metric_date', { ascending: true }),
      supabaseAdmin
        .from('seo_content_log')
        .select('title, url, content_type, target_keyword, word_count, status, author, published_at')
        .eq('seo_client_id', client.id)
        .order('published_at', { ascending: false })
        .limit(60),
      supabaseAdmin
        .from('seo_funnel')
        .select('stage, step_order, value')
        .eq('seo_client_id', client.id)
        .order('step_order', { ascending: true }),
      supabaseAdmin
        .from('seo_lead_sources')
        .select('source, medium, sessions, conversions, leads, revenue')
        .eq('seo_client_id', client.id)
        .order('leads', { ascending: false }),
      supabaseAdmin
        .from('seo_competitors')
        .select('domain, name, visibility_share, avg_position, keyword_overlap, is_client')
        .eq('seo_client_id', client.id)
        .order('visibility_share', { ascending: false }),
      supabaseAdmin
        .from('seo_realtime')
        .select('active_users, top_pages, source, captured_at')
        .eq('seo_client_id', client.id)
        .maybeSingle(),
    ]);

    return NextResponse.json({
      client,
      metrics: metricsRes.data || [],
      keywords: keywordsRes.data || [],
      integrations: (integrationsRes.data || []).map((i: any) => ({
        provider: i.provider,
        label: i.label,
        status: i.status,
        last_synced_at: i.last_synced_at,
        last_error: i.credentials?.last_sync_error || null,
      })),
      grid: gridRes.data || [],
      gbp: gbpRes.data || [],
      backlinks: backlinksRes.data || [],
      domainMetrics: domainRes.data || [],
      content: contentRes.data || [],
      funnel: funnelRes.data || [],
      leadSources: leadSourcesRes.data || [],
      competitors: competitorsRes.data || [],
      realtime: realtimeRes.data || null,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('API Error /api/seo/data:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
