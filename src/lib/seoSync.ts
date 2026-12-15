import type { SupabaseClient } from '@supabase/supabase-js';
import { refreshGoogleToken } from '@/lib/seoGoogleOAuth';

// Pulls GA4 + Search Console data for a single SEO client and upserts it into the
// tables the dashboard already reads. Provider keys line up with the dashboard's
// CANONICAL map: sessions/conversions/revenue come from 'ga4', clicks/impressions/
// avg_position come from 'search_console'.

export type SeoClientLite = { id: string; slug: string; name: string };

type GoogleCreds = {
  access_token?: string;
  refresh_token?: string;
  expiry?: number;
  property_id?: string | null;
  site_url?: string | null;
  [key: string]: unknown;
};

const DAY_MS = 24 * 60 * 60 * 1000;

const isoDaysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
const isoYesterday = () => isoDaysAgo(1);

// GA4 returns dates as YYYYMMDD.
const ga4DateToIso = (v: string) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;

async function ensureFreshToken(creds: GoogleCreds): Promise<GoogleCreds> {
  if (creds.access_token && creds.expiry && Date.now() < creds.expiry - 60_000) {
    return creds;
  }
  if (!creds.refresh_token) throw new Error('No refresh token stored');
  const tokens = await refreshGoogleToken(creds.refresh_token);
  return {
    ...creds,
    access_token: tokens.access_token,
    expiry: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    refresh_token: creds.refresh_token,
  };
}

async function syncGa4(sb: SupabaseClient, clientId: string, creds: GoogleCreds) {
  const propertyId = creds.property_id;
  if (!propertyId) return;
  const headers = { Authorization: `Bearer ${creds.access_token}`, 'Content-Type': 'application/json' };
  const base = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;
  const dateRanges = [{ startDate: '30daysAgo', endDate: 'yesterday' }];

  // Daily metrics
  const metricsRes = await fetch(base, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      dateRanges,
      dimensions: [{ name: 'date' }],
      metrics: [{ name: 'sessions' }, { name: 'conversions' }, { name: 'totalRevenue' }],
      limit: 1000,
    }),
  });
  const metricsJson = await metricsRes.json().catch(() => null);
  if (!metricsRes.ok) throw new Error(metricsJson?.error?.message || 'GA4 report failed');

  const metricRows = (metricsJson?.rows || [])
    .filter((r: any) => r?.dimensionValues?.[0]?.value)
    .map((r: any) => ({
      seo_client_id: clientId,
      metric_date: ga4DateToIso(String(r.dimensionValues[0].value)),
      provider: 'ga4',
      sessions: Number(r.metricValues?.[0]?.value || 0),
      conversions: Number(r.metricValues?.[1]?.value || 0),
      revenue: Number(r.metricValues?.[2]?.value || 0),
    }));
  if (metricRows.length) {
    const { error } = await sb.from('seo_metrics').upsert(metricRows, { onConflict: 'seo_client_id,metric_date,provider' });
    if (error) throw new Error(`seo_metrics: ${error.message}`);
  }

  // Lead-source attribution (channel grouping)
  const sourceRes = await fetch(base, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      dateRanges,
      dimensions: [{ name: 'sessionDefaultChannelGroup' }],
      metrics: [{ name: 'sessions' }, { name: 'conversions' }, { name: 'totalRevenue' }],
      limit: 50,
    }),
  });
  const sourceJson = await sourceRes.json().catch(() => null);
  const sourceRows = (sourceJson?.rows || [])
    .filter((r: any) => r?.dimensionValues?.[0]?.value)
    .map((r: any) => {
      const sessions = Number(r.metricValues?.[0]?.value || 0);
      const conversions = Number(r.metricValues?.[1]?.value || 0);
      return {
        seo_client_id: clientId,
        source: String(r.dimensionValues[0].value),
        medium: '',
        sessions,
        conversions,
        leads: Math.round(conversions),
        revenue: Number(r.metricValues?.[2]?.value || 0),
      };
    });
  if (sourceRows.length) {
    const { error } = await sb.from('seo_lead_sources').upsert(sourceRows, { onConflict: 'seo_client_id,source,medium' });
    if (error) throw new Error(`seo_lead_sources: ${error.message}`);
  }
}

async function syncSearchConsole(sb: SupabaseClient, clientId: string, creds: GoogleCreds) {
  const siteUrl = creds.site_url;
  if (!siteUrl) return;
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const headers = { Authorization: `Bearer ${creds.access_token}`, 'Content-Type': 'application/json' };
  const startDate = isoDaysAgo(31);
  const endDate = isoYesterday();

  // Daily clicks / impressions / avg position
  const dailyRes = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ startDate, endDate, dimensions: ['date'], rowLimit: 1000 }),
  });
  const dailyJson = await dailyRes.json().catch(() => null);
  if (!dailyRes.ok) throw new Error(dailyJson?.error?.message || 'Search Console query failed');

  const dailyRows = (dailyJson?.rows || [])
    .filter((r: any) => r?.keys?.[0])
    .map((r: any) => ({
      seo_client_id: clientId,
      metric_date: String(r.keys[0]),
      provider: 'search_console',
      clicks: Math.round(Number(r.clicks || 0)),
      impressions: Math.round(Number(r.impressions || 0)),
      avg_position: r.position != null ? Number(r.position) : null,
    }));
  if (dailyRows.length) {
    const { error } = await sb.from('seo_metrics').upsert(dailyRows, { onConflict: 'seo_client_id,metric_date,provider' });
    if (error) throw new Error(`seo_metrics: ${error.message}`);
  }

  // Top queries -> keywords
  const queryRes = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ startDate, endDate, dimensions: ['query'], rowLimit: 100 }),
  });
  const queryJson = await queryRes.json().catch(() => null);
  const keywordRows = (queryJson?.rows || [])
    .filter((r: any) => r?.keys?.[0])
    .map((r: any) => ({
      seo_client_id: clientId,
      keyword: String(r.keys[0]),
      position: r.position != null ? Math.round(Number(r.position)) : null,
      url: null,
      country: 'gbr',
    }));
  if (keywordRows.length) {
    const { error } = await sb.from('seo_keywords').upsert(keywordRows, { onConflict: 'seo_client_id,keyword' });
    if (error) throw new Error(`seo_keywords: ${error.message}`);
  }
}

// Runs every connected integration for one client. Never throws: returns a
// per-provider status map so the cron response stays informative.
export async function syncSeoClient(sb: SupabaseClient, client: SeoClientLite) {
  const results: Record<string, string> = {};

  // Attempt every Google integration that has a refresh token — not just those
  // currently marked "connected" — so a transient failure can recover next run.
  const { data: integrations } = await sb
    .from('seo_integrations')
    .select('id, provider, credentials, status')
    .eq('seo_client_id', client.id)
    .in('provider', ['ga4', 'search_console']);

  for (const integ of integrations || []) {
    const creds = (integ.credentials || {}) as GoogleCreds;
    if (!creds.refresh_token) continue;

    try {
      const fresh = await ensureFreshToken(creds);
      if (integ.provider === 'ga4') await syncGa4(sb, client.id, fresh);
      else await syncSearchConsole(sb, client.id, fresh);

      // Drop any previous failure note so the UI stops showing a stale error.
      const { last_sync_error: _omit, ...cleanCreds } = fresh as GoogleCreds & {
        last_sync_error?: string;
      };
      await sb
        .from('seo_integrations')
        .update({ credentials: cleanCreds, last_synced_at: new Date().toISOString(), status: 'connected' })
        .eq('id', integ.id);

      results[integ.provider] = 'ok';
    } catch (err: any) {
      const message = err?.message || 'unknown error';
      console.error(`[seo-sync] ${client.slug}/${integ.provider} failed:`, message);
      results[integ.provider] = `error: ${message}`;
      // Persist the reason so the admin UI can show why instead of a bare "not connected".
      await sb
        .from('seo_integrations')
        .update({ credentials: { ...creds, last_sync_error: message }, status: 'error' })
        .eq('id', integ.id);
    }
  }

  return results;
}
