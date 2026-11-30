import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// POST /api/seo/ingest
// Header: x-ingest-token: <seo_clients.ingest_token>
// Body:   { metrics?, keywords?, grid?, gbp?, backlinks?, domainMetrics?,
//           content?, funnel?, leadSources?, competitors?, realtime? }
// This is the push endpoint used to load data (and API sync jobs) into a dashboard.
// Row changes automatically broadcast to the client's realtime channel via DB triggers.
export async function POST(req: NextRequest) {
  try {
    const token = req.headers.get('x-ingest-token');
    if (!token) {
      return NextResponse.json({ error: 'Missing ingest token' }, { status: 401 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: client } = await supabaseAdmin
      .from('seo_clients')
      .select('id')
      .eq('ingest_token', token)
      .maybeSingle();

    if (!client) {
      return NextResponse.json({ error: 'Invalid ingest token' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const counts: Record<string, number> = {};

    const upsert = async (table: string, rows: any[], conflict: string) => {
      if (!rows.length) return;
      const { error } = await supabaseAdmin.from(table).upsert(rows, { onConflict: conflict });
      if (error) throw new Error(`${table}: ${error.message}`);
      counts[table] = rows.length;
    };

    const arr = (v: any) => (Array.isArray(v) ? v : []);

    // --- Metrics -----------------------------------------------------------
    await upsert(
      'seo_metrics',
      arr(body.metrics)
        .filter((m: any) => m && m.metric_date)
        .map((m: any) => ({
          seo_client_id: client.id,
          metric_date: m.metric_date,
          provider: m.provider || 'aggregate',
          impressions: Number(m.impressions ?? 0),
          clicks: Number(m.clicks ?? 0),
          sessions: Number(m.sessions ?? 0),
          conversions: Number(m.conversions ?? 0),
          spend: Number(m.spend ?? 0),
          revenue: Number(m.revenue ?? 0),
          avg_position: m.avg_position ?? null,
          extra: m.extra ?? {},
        })),
      'seo_client_id,metric_date,provider'
    );

    // --- Keywords ----------------------------------------------------------
    await upsert(
      'seo_keywords',
      arr(body.keywords)
        .filter((k: any) => k && k.keyword)
        .map((k: any) => ({
          seo_client_id: client.id,
          keyword: k.keyword,
          search_volume: Number(k.search_volume ?? 0),
          position: k.position ?? null,
          previous_position: k.previous_position ?? null,
          url: k.url ?? null,
          country: k.country ?? 'GB',
        })),
      'seo_client_id,keyword'
    );

    // --- Local grid rankings ----------------------------------------------
    await upsert(
      'seo_grid_rankings',
      arr(body.grid)
        .filter((g: any) => g && g.keyword && g.row_index != null && g.col_index != null)
        .map((g: any) => ({
          seo_client_id: client.id,
          keyword: g.keyword,
          row_index: Number(g.row_index ?? 0),
          col_index: Number(g.col_index ?? 0),
          lat: g.lat ?? null,
          lng: g.lng ?? null,
          grid_size: Number(g.grid_size ?? 5),
          position: g.position ?? null,
          checked_at: g.checked_at || new Date().toISOString(),
          extra: g.extra ?? {},
        })),
      'seo_client_id,keyword,row_index,col_index'
    );

    // --- Google Business Profile insights ----------------------------------
    await upsert(
      'seo_gbp_insights',
      arr(body.gbp)
        .filter((g: any) => g && g.metric_date)
        .map((g: any) => ({
          seo_client_id: client.id,
          metric_date: g.metric_date,
          views: Number(g.views ?? 0),
          searches: Number(g.searches ?? 0),
          calls: Number(g.calls ?? 0),
          direction_requests: Number(g.direction_requests ?? 0),
          website_clicks: Number(g.website_clicks ?? 0),
          photo_views: Number(g.photo_views ?? 0),
          messages: Number(g.messages ?? 0),
          bookings: Number(g.bookings ?? 0),
          avg_rating: g.avg_rating ?? null,
          review_count: Number(g.review_count ?? 0),
          extra: g.extra ?? {},
        })),
      'seo_client_id,metric_date'
    );

    // --- Backlinks ---------------------------------------------------------
    await upsert(
      'seo_backlinks',
      arr(body.backlinks)
        .filter((b: any) => b && b.source_url && b.source_domain)
        .map((b: any) => ({
          seo_client_id: client.id,
          source_url: b.source_url,
          source_domain: b.source_domain,
          target_url: b.target_url ?? null,
          anchor_text: b.anchor_text ?? null,
          domain_authority: b.domain_authority ?? null,
          page_authority: b.page_authority ?? null,
          spam_score: b.spam_score ?? null,
          link_type: b.link_type ?? 'follow',
          first_seen: b.first_seen ?? null,
          last_seen: b.last_seen ?? null,
          is_live: b.is_live ?? true,
        })),
      'seo_client_id,source_url'
    );

    // --- Domain authority trend -------------------------------------------
    await upsert(
      'seo_domain_metrics',
      arr(body.domainMetrics)
        .filter((d: any) => d && d.metric_date)
        .map((d: any) => ({
          seo_client_id: client.id,
          metric_date: d.metric_date,
          domain_authority: d.domain_authority ?? null,
          referring_domains: d.referring_domains ?? null,
          backlinks_count: d.backlinks_count ?? null,
          spam_score: d.spam_score ?? null,
          organic_keywords: d.organic_keywords ?? null,
          organic_traffic: d.organic_traffic ?? null,
        })),
      'seo_client_id,metric_date'
    );

    // --- Content log -------------------------------------------------------
    await upsert(
      'seo_content_log',
      arr(body.content)
        .filter((c: any) => c && c.title)
        .map((c: any) => ({
          seo_client_id: client.id,
          title: c.title,
          url: c.url ?? null,
          content_type: c.content_type ?? 'article',
          target_keyword: c.target_keyword ?? null,
          word_count: c.word_count ?? null,
          status: c.status ?? 'published',
          author: c.author ?? null,
          published_at: c.published_at ?? null,
        })),
      'seo_client_id,title'
    );

    // --- Conversion funnel -------------------------------------------------
    await upsert(
      'seo_funnel',
      arr(body.funnel)
        .filter((f: any) => f && f.stage)
        .map((f: any) => ({
          seo_client_id: client.id,
          stage: f.stage,
          step_order: Number(f.step_order ?? 0),
          value: Number(f.value ?? 0),
        })),
      'seo_client_id,stage'
    );

    // --- Lead-source attribution ------------------------------------------
    await upsert(
      'seo_lead_sources',
      arr(body.leadSources)
        .filter((s: any) => s && s.source)
        .map((s: any) => ({
          seo_client_id: client.id,
          source: s.source,
          medium: s.medium ?? null,
          sessions: Number(s.sessions ?? 0),
          conversions: Number(s.conversions ?? 0),
          leads: Number(s.leads ?? 0),
          revenue: Number(s.revenue ?? 0),
          period_start: s.period_start ?? null,
          period_end: s.period_end ?? null,
        })),
      'seo_client_id,source,medium'
    );

    // --- Competitor visibility --------------------------------------------
    await upsert(
      'seo_competitors',
      arr(body.competitors)
        .filter((c: any) => c && c.domain)
        .map((c: any) => ({
          seo_client_id: client.id,
          domain: c.domain,
          name: c.name ?? null,
          visibility_share: Number(c.visibility_share ?? 0),
          avg_position: c.avg_position ?? null,
          keyword_overlap: c.keyword_overlap ?? null,
          is_client: c.is_client ?? false,
        })),
      'seo_client_id,domain'
    );

    // --- Realtime snapshot (manual override) ------------------------------
    if (body.realtime && typeof body.realtime.active_users === 'number') {
      const { error } = await supabaseAdmin.from('seo_realtime').upsert(
        {
          seo_client_id: client.id,
          active_users: Number(body.realtime.active_users ?? 0),
          top_pages: body.realtime.top_pages ?? [],
          source: body.realtime.source ?? 'ingest',
          captured_at: new Date().toISOString(),
        },
        { onConflict: 'seo_client_id' }
      );
      if (error) throw new Error(`seo_realtime: ${error.message}`);
      counts.seo_realtime = 1;
    }

    return NextResponse.json({ success: true, counts });
  } catch (err: any) {
    console.error('API Error /api/seo/ingest:', err);
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 });
  }
}
