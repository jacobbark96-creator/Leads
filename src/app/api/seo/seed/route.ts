import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireSeoAdmin } from '@/lib/seoAdminAuth';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// POST /api/seo/seed  { id }
// Generates 90 days of sample data across every dataset so a new dashboard
// has something to render before the real API integrations are wired up.
export async function POST(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  try {
    const { id } = await req.json();
    if (!id) return NextResponse.json({ error: 'Missing client id' }, { status: 400 });

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: client } = await supabaseAdmin
      .from('seo_clients')
      .select('id, name')
      .eq('id', id)
      .maybeSingle();
    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });

    const today = new Date();
    const dayISO = (offset: number) => {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      return d.toISOString().slice(0, 10);
    };
    const rand = (min: number, max: number) => Math.random() * (max - min) + min;

    // --- Metrics -----------------------------------------------------------
    const providers = ['ga4', 'google_ads', 'search_console'];
    const metrics: any[] = [];
    for (let i = 89; i >= 0; i--) {
      const date = dayISO(i);
      const progress = (90 - i) / 90;
      const wobble = Math.sin(i / 4) * 0.15 + 1;
      for (const provider of providers) {
        const base =
          provider === 'ga4' ? { sessions: 420, conversions: 9, revenue: 540 }
          : provider === 'google_ads' ? { sessions: 180, conversions: 6, spend: 140, revenue: 380 }
          : { impressions: 24000, clicks: 620, avg_position: 12.5 };
        const f = progress * wobble;
        metrics.push({
          seo_client_id: client.id,
          metric_date: date,
          provider,
          impressions: Math.round((base.impressions ?? 0) * (0.6 + f)),
          clicks: Math.round((base.clicks ?? 0) * (0.6 + f)),
          sessions: Math.round((base.sessions ?? 0) * (0.6 + f)),
          conversions: Number(((base.conversions ?? 0) * (0.6 + f)).toFixed(2)),
          spend: Number(((base.spend ?? 0) * (0.6 + f)).toFixed(2)),
          revenue: Number(((base.revenue ?? 0) * (0.6 + f)).toFixed(2)),
          avg_position: base.avg_position ? Number((base.avg_position / (0.8 + progress * 0.4)).toFixed(1)) : null,
        });
      }
    }

    // --- Keywords ----------------------------------------------------------
    const seedKeywords = [
      'solar panel installation', 'solar panels near me', 'best solar installer',
      'renewable energy grants uk', 'solar panel cost', 'battery storage',
      'air source heat pump', 'ev charger installation', 'commercial solar',
      'solar maintenance', 'a-rated boiler installation', 'loft insulation',
      'roof solar panels', 'solar panel quotes', 'home energy efficiency',
      'solar panel finance', 'tesla powerwall installer', 'insulation grants',
      'heat pump grants', 'smart meter installation', 'carbon footprint reduction',
      'green energy tariff', 'solar inverter repair', 'ground source heat pump',
      'solar pv installer',
    ];
    const keywords = seedKeywords.map((keyword) => {
      const position = 1 + Math.floor(Math.random() * 30);
      const delta = Math.floor(Math.random() * 7) - 3;
      return {
        seo_client_id: client.id,
        keyword,
        search_volume: Math.floor(Math.random() * 9000) + 200,
        position,
        previous_position: Math.max(1, position + delta),
        url: `https://example.com/${keyword.replace(/\s+/g, '-')}`,
        country: 'GB',
      };
    });

    // --- Local grid rankings (5x5 around a city centre) --------------------
    const CENTER = { lat: 53.4808, lng: -2.2426 }; // Manchester
    const STEP = 0.02; // ~2.2km between grid points
    const gridKeywords = ['solar panel installation', 'solar panels near me', 'battery storage'];
    const grid: any[] = [];
    for (const keyword of gridKeywords) {
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          const dist = Math.abs(r - 2) + Math.abs(c - 2); // 0 at centre, 4 at corners
          const position = Math.max(1, Math.min(20, 1 + dist * 3 + Math.floor(rand(-1, 2))));
          grid.push({
            seo_client_id: client.id,
            keyword,
            row_index: r,
            col_index: c,
            lat: Number((CENTER.lat + (2 - r) * STEP).toFixed(5)),
            lng: Number((CENTER.lng + (c - 2) * STEP).toFixed(5)),
            grid_size: 5,
            position,
            checked_at: new Date().toISOString(),
          });
        }
      }
    }

    // --- GBP insights ------------------------------------------------------
    const gbp: any[] = [];
    for (let i = 89; i >= 0; i--) {
      const progress = (90 - i) / 90;
      gbp.push({
        seo_client_id: client.id,
        metric_date: dayISO(i),
        views: Math.round(rand(600, 1100) * (0.7 + progress * 0.5)),
        searches: Math.round(rand(250, 500) * (0.7 + progress * 0.5)),
        calls: Math.round(rand(8, 22) * (0.8 + progress * 0.4)),
        direction_requests: Math.round(rand(5, 16) * (0.8 + progress * 0.4)),
        website_clicks: Math.round(rand(40, 90) * (0.8 + progress * 0.4)),
        photo_views: Math.round(rand(120, 260) * (0.8 + progress * 0.4)),
        messages: Math.round(rand(0, 5)),
        bookings: Math.round(rand(0, 3)),
        avg_rating: Number((4.6 + rand(-0.2, 0.3)).toFixed(1)),
        review_count: Math.round(96 + progress * 24),
      });
    }

    // --- Backlinks ---------------------------------------------------------
    const linkDomains = [
      'solarpedia.co.uk', 'renewableenergyhub.co.uk', 'buildersmerchant.co.uk',
      'thegreenage.co.uk', 'energysavingtrust.org.uk', 'trustatrader.com',
      'which.co.uk', 'checkatrade.com', 'homebuilding.co.uk', 'moneysavingexpert.com',
      'solarpowerportal.co.uk', 'businessgreen.com', 'construction.co.uk',
      'local.gov.uk', 'chamberofcommerce.co.uk', 'bbc.co.uk', 'theguardian.com',
      'independent.co.uk', 'linkedin.com', 'yell.com',
    ];
    const backlinks = linkDomains.map((source_domain, idx) => ({
      seo_client_id: client.id,
      source_url: `https://${source_domain}/articles/${seedKeywords[idx % seedKeywords.length].replace(/\s+/g, '-')}`,
      source_domain,
      target_url: 'https://cc-renewables.co.uk/',
      anchor_text: idx % 2 === 0 ? seedKeywords[idx % seedKeywords.length] : client.name,
      domain_authority: Math.round(rand(24, 86)),
      page_authority: Math.round(rand(18, 62)),
      spam_score: Math.round(rand(0, 12)),
      link_type: idx % 5 === 0 ? 'nofollow' : 'follow',
      first_seen: new Date(Date.now() - Math.round(rand(5, 400)) * 86400000).toISOString(),
      last_seen: new Date().toISOString(),
      is_live: true,
    }));

    // --- Domain authority trend -------------------------------------------
    const domainMetrics: any[] = [];
    let da = 28;
    let refDomains = 120;
    for (let i = 89; i >= 0; i--) {
      da += rand(-0.15, 0.32);
      refDomains += rand(-1, 4);
      domainMetrics.push({
        seo_client_id: client.id,
        metric_date: dayISO(i),
        domain_authority: Number(da.toFixed(1)),
        referring_domains: Math.round(refDomains),
        backlinks_count: Math.round(refDomains * rand(1.6, 2.4)),
        spam_score: Number(rand(1, 5).toFixed(1)),
        organic_keywords: Math.round(rand(420, 980)),
        organic_traffic: Math.round(rand(3800, 9200)),
      });
    }

    // --- Content log -------------------------------------------------------
    const contentTitles = [
      'How Much Do Solar Panels Cost in the UK in 2026?',
      'Air Source Heat Pump vs Gas Boiler: Full Cost Comparison',
      'The Complete Guide to the Boiler Upgrade Scheme',
      'Best Battery Storage Systems for UK Homes',
      'EV Charger Installation: What You Need to Know',
      'Solar Panel Grants for UK Homeowners: 2026 Update',
      'Commercial Solar: A Guide for UK Businesses',
      'How to Maximise Your Solar Panel Efficiency',
      'Ground Source vs Air Source Heat Pumps Explained',
      'Insulation Grants: Are You Eligible?',
    ];
    const content = contentTitles.map((title, idx) => ({
      seo_client_id: client.id,
      title,
      url: `https://cc-renewables.co.uk/blog/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
      content_type: idx % 4 === 0 ? 'landing_page' : 'article',
      target_keyword: seedKeywords[idx % seedKeywords.length],
      word_count: Math.round(rand(900, 2400)),
      status: 'published',
      author: ['Jake B.', 'Sophie R.', 'Kairo Studio'][idx % 3],
      published_at: dayISO(Math.round(rand(3, 150))),
    }));

    // --- Conversion funnel -------------------------------------------------
    const base = 12400;
    const funnel = [
      { stage: 'Search Impressions', step_order: 0, value: base * 30 },
      { stage: 'Sessions', step_order: 1, value: base },
      { stage: 'Engaged Sessions', step_order: 2, value: Math.round(base * 0.58) },
      { stage: 'Enquiries / Conversions', step_order: 3, value: Math.round(base * 0.041) },
      { stage: 'Qualified Leads', step_order: 4, value: Math.round(base * 0.022) },
      { stage: 'Customers Won', step_order: 5, value: Math.round(base * 0.008) },
    ].map((f) => ({ ...f, seo_client_id: client.id }));

    // --- Lead-source attribution ------------------------------------------
    const leadSources = [
      { source: 'google', medium: 'organic', sessions: 8200, leads: 96, revenue: 148000, conversions: 132 },
      { source: 'google', medium: 'cpc', sessions: 3100, leads: 54, revenue: 91000, conversions: 71 },
      { source: 'direct', medium: '(none)', sessions: 1900, leads: 22, revenue: 38000, conversions: 27 },
      { source: 'facebook', medium: 'paid_social', sessions: 1400, leads: 18, revenue: 26000, conversions: 21 },
      { source: 'instagram', medium: 'organic_social', sessions: 900, leads: 9, revenue: 12000, conversions: 11 },
      { source: 'bing', medium: 'organic', sessions: 640, leads: 7, revenue: 9500, conversions: 8 },
      { source: 'referral', medium: 'referral', sessions: 520, leads: 6, revenue: 15500, conversions: 9 },
      { source: 'email', medium: 'email', sessions: 380, leads: 4, revenue: 6000, conversions: 5 },
    ].map((s) => ({
      ...s,
      seo_client_id: client.id,
      conversions: Number(s.conversions),
      revenue: Number(s.revenue),
      period_start: dayISO(29),
      period_end: dayISO(0),
    }));

    // --- Competitor visibility --------------------------------------------
    const competitors = [
      { domain: 'cc-renewables.co.uk', name: 'Closecooper Renewables', visibility_share: 34.2, avg_position: 6.4, keyword_overlap: 0, is_client: true },
      { domain: 'solarglobaluk.com', name: 'Solar Global UK', visibility_share: 26.8, avg_position: 8.1, keyword_overlap: 142, is_client: false },
      { domain: 'greenskiesenergy.co.uk', name: 'Green Skies Energy', visibility_share: 18.5, avg_position: 11.2, keyword_overlap: 118, is_client: false },
      { domain: 'ecopowersolutions.co.uk', name: 'EcoPower Solutions', visibility_share: 12.1, avg_position: 14.6, keyword_overlap: 96, is_client: false },
      { domain: 'brighterhomesolar.co.uk', name: 'Brighter Home Solar', visibility_share: 8.4, avg_position: 17.9, keyword_overlap: 74, is_client: false },
    ].map((c) => ({ ...c, seo_client_id: client.id }));

    // --- Persist -----------------------------------------------------------
    const errors: string[] = [];
    const run = async (label: string, fn: () => PromiseLike<{ error: any }>) => {
      try {
        const { error } = await fn();
        if (error) errors.push(`${label}: ${error.message}`);
      } catch (e: any) {
        errors.push(`${label}: ${e.message}`);
      }
    };

    await run('metrics', () => supabaseAdmin.from('seo_metrics').upsert(metrics, { onConflict: 'seo_client_id,metric_date,provider' }));
    await run('keywords', () => supabaseAdmin.from('seo_keywords').upsert(keywords, { onConflict: 'seo_client_id,keyword' }));
    await run('grid', () => supabaseAdmin.from('seo_grid_rankings').upsert(grid, { onConflict: 'seo_client_id,keyword,row_index,col_index' }));
    await run('gbp', () => supabaseAdmin.from('seo_gbp_insights').upsert(gbp, { onConflict: 'seo_client_id,metric_date' }));
    await run('backlinks', () => supabaseAdmin.from('seo_backlinks').upsert(backlinks, { onConflict: 'seo_client_id,source_url' }));
    await run('domainMetrics', () => supabaseAdmin.from('seo_domain_metrics').upsert(domainMetrics, { onConflict: 'seo_client_id,metric_date' }));
    await run('content', () => supabaseAdmin.from('seo_content_log').upsert(content, { onConflict: 'seo_client_id,title' }));
    await run('funnel', () => supabaseAdmin.from('seo_funnel').upsert(funnel, { onConflict: 'seo_client_id,stage' }));
    await run('leadSources', () => supabaseAdmin.from('seo_lead_sources').upsert(leadSources, { onConflict: 'seo_client_id,source,medium' }));
    await run('competitors', () => supabaseAdmin.from('seo_competitors').upsert(competitors, { onConflict: 'seo_client_id,domain' }));
    await run('realtime', () =>
      supabaseAdmin.from('seo_realtime').upsert(
        {
          seo_client_id: client.id,
          active_users: Math.round(rand(18, 64)),
          top_pages: [
            { path: '/', users: Math.round(rand(8, 30)) },
            { path: '/solar-panel-installation', users: Math.round(rand(5, 18)) },
            { path: '/battery-storage', users: Math.round(rand(3, 12)) },
          ],
          source: 'ga4',
          captured_at: new Date().toISOString(),
        },
        { onConflict: 'seo_client_id' }
      )
    );

    return NextResponse.json({
      success: true,
      metricsUpserted: metrics.length,
      keywordsUpserted: keywords.length,
      gridUpserted: grid.length,
      gbpUpserted: gbp.length,
      backlinksUpserted: backlinks.length,
      contentUpserted: content.length,
      ...(errors.length ? { warnings: errors } : {}),
    });
  } catch (err: any) {
    console.error('API Error POST /api/seo/seed:', err);
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 });
  }
}
