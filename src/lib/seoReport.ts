import type { SupabaseClient } from '@supabase/supabase-js';

// Builds the white-label SEO report (HTML) used by the scheduled email summary
// and the "send report now" action. Runs server-side with the service role.

export type SeoReportClient = {
  id: string;
  slug: string;
  name: string;
  company_name: string | null;
  contact_email: string | null;
  website: string | null;
  logo_url: string | null;
  accent_color: string | null;
  white_label_name: string | null;
  white_label_tagline: string | null;
};

type Row = Record<string, any>;

const CANONICAL: Record<string, string> = {
  sessions: 'ga4',
  conversions: 'ga4',
  revenue: 'ga4',
  spend: 'google_ads',
  impressions: 'search_console',
  clicks: 'search_console',
  avg_position: 'search_console',
};

const fmtNum = (n: number) => {
  if (!isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return Math.round(n).toLocaleString();
};
const fmtMoney = (n: number) => `£${Math.round(n || 0).toLocaleString()}`;
const esc = (s: any) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function dayOffset(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  return d.toISOString().slice(0, 10);
}

// Sum a metric field for the provider that owns it (falling back to any provider
// that reports the field), within an inclusive date window.
function windowSum(metrics: Row[], field: string, fromISO: string, toISO: string) {
  const preferred = CANONICAL[field];
  const pick = (rows: Row[]) => rows.filter((r) => r.metric_date >= fromISO && r.metric_date <= toISO);
  let rows = pick(metrics.filter((m) => m.provider === preferred));
  if (!rows.length) rows = pick(metrics);
  return rows.reduce((sum, r) => sum + (Number(r[field]) || 0), 0);
}

function windowAvg(metrics: Row[], field: string, fromISO: string, toISO: string) {
  const rows = metrics.filter((m) => m.metric_date >= fromISO && m.metric_date <= toISO);
  const vals = rows.map((r) => Number(r[field])).filter((v) => isFinite(v) && v > 0);
  if (!vals.length) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export type SeoReportPayload = {
  client: SeoReportClient;
  metrics: Row[];
  keywords: Row[];
  gbp: Row[];
  domainMetrics: Row[];
  backlinks: Row[];
  content: Row[];
  funnel: Row[];
  leadSources: Row[];
  competitors: Row[];
};

export async function loadSeoReportData(
  supabaseAdmin: SupabaseClient,
  client: SeoReportClient
): Promise<SeoReportPayload> {
  const since = dayOffset(89);
  const [metrics, keywords, gbp, domainMetrics, backlinks, content, funnel, leadSources, competitors] =
    await Promise.all([
      supabaseAdmin
        .from('seo_metrics')
        .select('metric_date, provider, impressions, clicks, sessions, conversions, spend, revenue, avg_position')
        .eq('seo_client_id', client.id)
        .gte('metric_date', since),
      supabaseAdmin
        .from('seo_keywords')
        .select('keyword, search_volume, position, previous_position')
        .eq('seo_client_id', client.id)
        .order('search_volume', { ascending: false }),
      supabaseAdmin
        .from('seo_gbp_insights')
        .select('metric_date, views, searches, calls, direction_requests, website_clicks, avg_rating, review_count')
        .eq('seo_client_id', client.id)
        .gte('metric_date', since),
      supabaseAdmin
        .from('seo_domain_metrics')
        .select('metric_date, domain_authority, referring_domains, backlinks_count, organic_traffic')
        .eq('seo_client_id', client.id)
        .gte('metric_date', since)
        .order('metric_date', { ascending: true }),
      supabaseAdmin
        .from('seo_backlinks')
        .select('source_domain, domain_authority, link_type, is_live')
        .eq('seo_client_id', client.id)
        .order('domain_authority', { ascending: false })
        .limit(100),
      supabaseAdmin
        .from('seo_content_log')
        .select('title, url, published_at, word_count')
        .eq('seo_client_id', client.id)
        .order('published_at', { ascending: false })
        .limit(10),
      supabaseAdmin
        .from('seo_funnel')
        .select('stage, step_order, value')
        .eq('seo_client_id', client.id)
        .order('step_order', { ascending: true }),
      supabaseAdmin
        .from('seo_lead_sources')
        .select('source, medium, sessions, leads, revenue')
        .eq('seo_client_id', client.id)
        .order('leads', { ascending: false }),
      supabaseAdmin
        .from('seo_competitors')
        .select('domain, name, visibility_share, avg_position, is_client')
        .eq('seo_client_id', client.id)
        .order('visibility_share', { ascending: false }),
    ]);

  return {
    client,
    metrics: metrics.data || [],
    keywords: keywords.data || [],
    gbp: gbp.data || [],
    domainMetrics: domainMetrics.data || [],
    backlinks: backlinks.data || [],
    content: content.data || [],
    funnel: funnel.data || [],
    leadSources: leadSources.data || [],
    competitors: competitors.data || [],
  };
}

export function renderSeoReportEmail(payload: SeoReportPayload): { subject: string; html: string } {
  const { client } = payload;
  const accent = client.accent_color || '#2563eb';
  const brand = client.white_label_name || client.name;
  const tagline = client.white_label_tagline || 'SEO Performance Report';

  const cur30 = { from: dayOffset(29), to: dayOffset(0) };
  const prev30 = { from: dayOffset(59), to: dayOffset(30) };

  const pct = (curr: number, prev: number) => {
    if (!prev) return null;
    return ((curr - prev) / prev) * 100;
  };

  const kpi = (label: string, curr: number, prev: number, money = false) => {
    const delta = pct(curr, prev);
    const arrow = delta == null ? '' : delta >= 0 ? '▲' : '▼';
    const colour = delta == null ? '#94a3b8' : delta >= 0 ? '#059669' : '#dc2626';
    const deltaText = delta == null ? '—' : `${arrow} ${Math.abs(delta).toFixed(1)}%`;
    return `
      <td style="padding:14px 16px;border:1px solid #eef2f7;border-radius:12px;" width="25%" valign="top">
        <div style="font-size:22px;font-weight:800;color:#0f172a;letter-spacing:-0.5px;">${money ? fmtMoney(curr) : fmtNum(curr)}</div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#94a3b8;margin-top:4px;">${esc(label)}</div>
        <div style="font-size:11px;font-weight:700;color:${colour};margin-top:6px;">${deltaText} vs prev. 30d</div>
      </td>`;
  };

  const sessions = windowSum(payload.metrics, 'sessions', cur30.from, cur30.to);
  const sessionsPrev = windowSum(payload.metrics, 'sessions', prev30.from, prev30.to);
  const conversions = windowSum(payload.metrics, 'conversions', cur30.from, cur30.to);
  const conversionsPrev = windowSum(payload.metrics, 'conversions', prev30.from, prev30.to);
  const leads = payload.leadSources.reduce((s, r) => s + (Number(r.leads) || 0), 0);
  const revenue = payload.leadSources.reduce((s, r) => s + (Number(r.revenue) || 0), 0);

  const latestDomain = payload.domainMetrics[payload.domainMetrics.length - 1] || {};
  const firstDomain = payload.domainMetrics[0] || {};
  const da = latestDomain.domain_authority ?? null;
  const daStart = firstDomain.domain_authority ?? null;
  const daDelta = da != null && daStart != null ? da - daStart : null;

  const refDomains = latestDomain.referring_domains ?? payload.backlinks.length;
  const liveLinks = payload.backlinks.filter((b) => b.is_live).length;

  const top10 = payload.keywords.filter((k) => (k.position ?? 999) <= 10).length;
  const gbpCalls = payload.gbp.reduce((s, r) => s + (Number(r.calls) || 0), 0);
  const gbpDirections = payload.gbp.reduce((s, r) => s + (Number(r.direction_requests) || 0), 0);
  const gbpClicks = payload.gbp.reduce((s, r) => s + (Number(r.website_clicks) || 0), 0);

  const topKeywords = payload.keywords.slice(0, 8);
  const topSources = payload.leadSources.slice(0, 6);
  const topBacklinks = payload.backlinks.slice(0, 8);
  const topCompetitors = payload.competitors.slice(0, 5);
  const recentContent = payload.content.slice(0, 6);
  const funnel = payload.funnel.slice().sort((a, b) => (a.step_order || 0) - (b.step_order || 0));

  const sectionTitle = (t: string) =>
    `<h2 style="font-size:15px;font-weight:800;color:#0f172a;margin:32px 0 12px;letter-spacing:-0.2px;">${esc(t)}</h2>`;

  const table = (headers: string[], rows: string[][]) => `
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;">
      <thead>
        <tr>${headers
          .map(
            (h) =>
              `<th style="text-align:left;padding:8px 10px;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:1px;color:#94a3b8;border-bottom:1px solid #eef2f7;">${esc(h)}</th>`
          )
          .join('')}</tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (r) =>
              `<tr>${r
                .map(
                  (c, i) =>
                    `<td style="padding:9px 10px;border-bottom:1px solid #f4f6fa;color:#334155;font-weight:${i === 0 ? '700' : '500'};">${c}</td>`
                )
                .join('')}</tr>`
          )
          .join('')}
      </tbody>
    </table>`;

  const funnelHtml = funnel.length
    ? `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;">` +
      funnel
        .map((f, i) => {
          const prev = i > 0 ? Number(funnel[i - 1].value) || 0 : 0;
          const rate = prev ? ` <span style="color:#94a3b8;font-weight:600;">(${((Number(f.value) / prev) * 100).toFixed(1)}%)</span>` : '';
          return `<tr><td style="padding:8px 0;color:#334155;font-weight:700;">${esc(f.stage)}</td><td style="padding:8px 0;text-align:right;color:#0f172a;font-weight:800;">${fmtNum(Number(f.value) || 0)}${rate}</td></tr>`;
        })
        .join('') +
      `</table>`
    : `<p style="color:#94a3b8;font-size:13px;">No funnel data yet.</p>`;

  const subject = `${brand} — ${tagline} · ${new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`;

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif;">
  <div style="max-width:680px;margin:0 auto;padding:24px 12px;">
    <div style="background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #eef2f7;">
      <div style="background:${accent};padding:26px 28px;">
        <table width="100%" cellpadding="0" cellspacing="0"><tr>
          <td valign="middle">
            <div style="font-size:20px;font-weight:900;color:#ffffff;letter-spacing:-0.4px;">${esc(brand)}</div>
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:2px;color:rgba(255,255,255,0.75);margin-top:4px;">${esc(tagline)}</div>
          </td>
          <td valign="middle" align="right" style="font-size:11px;color:rgba(255,255,255,0.85);font-weight:700;">
            ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
          </td>
        </tr></table>
      </div>

      <div style="padding:24px 28px 32px;">
        <p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 4px;">Hi${client.contact_email ? '' : ''},</p>
        <p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 20px;">
          Here is your latest performance summary. Numbers cover the last 30 days unless stated otherwise.
        </p>

        <table width="100%" cellpadding="0" cellspacing="0"><tr>
          ${kpi('Sessions', sessions, sessionsPrev)}
          ${kpi('Conversions', conversions, conversionsPrev)}
          ${kpi('Leads', leads, 0)}
          ${kpi('Revenue', revenue, 0, true)}
        </tr></table>

        <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;"><tr>
          <td style="padding:14px 16px;border:1px solid #eef2f7;border-radius:12px;" width="33%" valign="top">
            <div style="font-size:20px;font-weight:800;color:#0f172a;">${da != null ? Number(da).toFixed(0) : '—'}</div>
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#94a3b8;margin-top:4px;">Domain Authority</div>
            ${daDelta != null ? `<div style="font-size:11px;font-weight:700;color:${daDelta >= 0 ? '#059669' : '#dc2626'};margin-top:6px;">${daDelta >= 0 ? '▲' : '▼'} ${Math.abs(daDelta).toFixed(1)} in 90d</div>` : ''}
          </td>
          <td style="padding:14px 16px;border:1px solid #eef2f7;border-radius:12px;" width="33%" valign="top">
            <div style="font-size:20px;font-weight:800;color:#0f172a;">${fmtNum(refDomains)}</div>
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#94a3b8;margin-top:4px;">Referring Domains</div>
            <div style="font-size:11px;font-weight:700;color:#64748b;margin-top:6px;">${fmtNum(liveLinks)} live links tracked</div>
          </td>
          <td style="padding:14px 16px;border:1px solid #eef2f7;border-radius:12px;" width="33%" valign="top">
            <div style="font-size:20px;font-weight:800;color:#0f172a;">${top10}<span style="font-size:12px;color:#94a3b8;font-weight:700;"> / ${payload.keywords.length}</span></div>
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#94a3b8;margin-top:4px;">Keywords in Top 10</div>
          </td>
        </tr></table>

        ${sectionTitle('Conversion funnel')}
        ${funnelHtml}

        ${topSources.length ? sectionTitle('Lead sources') + table(
          ['Source', 'Sessions', 'Leads', 'Revenue'],
          topSources.map((s) => [
            esc(`${s.source}${s.medium ? ' / ' + s.medium : ''}`),
            fmtNum(Number(s.sessions) || 0),
            fmtNum(Number(s.leads) || 0),
            fmtMoney(Number(s.revenue) || 0),
          ])
        ) : ''}

        ${gbpCalls + gbpDirections + gbpClicks > 0 ? sectionTitle('Google Business Profile (90d)') + table(
          ['Metric', 'Total'],
          [
            ['Calls', fmtNum(gbpCalls)],
            ['Direction requests', fmtNum(gbpDirections)],
            ['Website clicks', fmtNum(gbpClicks)],
          ]
        ) : ''}

        ${topKeywords.length ? sectionTitle('Top keywords') + table(
          ['Keyword', 'Volume', 'Position', 'Change'],
          topKeywords.map((k) => {
            const delta = k.position != null && k.previous_position != null ? k.previous_position - k.position : null;
            const change = delta == null ? '—' : delta > 0 ? `<span style="color:#059669;">▲ ${delta}</span>` : delta < 0 ? `<span style="color:#dc2626;">▼ ${Math.abs(delta)}</span>` : '0';
            return [esc(k.keyword), fmtNum(Number(k.search_volume) || 0), String(k.position ?? '—'), change];
          })
        ) : ''}

        ${topBacklinks.length ? sectionTitle('Top referring domains') + table(
          ['Domain', 'Authority', 'Type'],
          topBacklinks.map((b) => [esc(b.source_domain), String(b.domain_authority ?? '—'), esc(b.link_type || 'follow')])
        ) : ''}

        ${topCompetitors.length ? sectionTitle('Competitor visibility share') + table(
          ['Competitor', 'Visibility', 'Avg. position'],
          topCompetitors.map((c) => [
            `${esc(c.name || c.domain)}${c.is_client ? ' <span style="color:#059669;">(you)</span>' : ''}`,
            `${Number(c.visibility_share || 0).toFixed(1)}%`,
            c.avg_position != null ? Number(c.avg_position).toFixed(1) : '—',
          ])
        ) : ''}

        ${recentContent.length ? sectionTitle('Recently published') + table(
          ['Title', 'Words', 'Published'],
          recentContent.map((c) => [esc(c.title), fmtNum(Number(c.word_count) || 0), esc(c.published_at || '—')])
        ) : ''}

        <div style="margin-top:32px;padding-top:20px;border-top:1px solid #eef2f7;text-align:center;">
          <p style="font-size:12px;color:#94a3b8;margin:0;">
            Prepared by ${esc(brand)}${client.website ? ` · <a href="${esc(client.website)}" style="color:${accent};text-decoration:none;font-weight:700;">${esc(client.website.replace(/^https?:\/\//, ''))}</a>` : ''}
          </p>
        </div>
      </div>
    </div>
  </div>
</body></html>`;

  return { subject, html };
}
