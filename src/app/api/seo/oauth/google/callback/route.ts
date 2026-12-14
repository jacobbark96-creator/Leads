import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  discoverGoogleAccount,
  exchangeGoogleCode,
  googleConfigured,
  verifyState,
} from '@/lib/seoGoogleOAuth';
import { syncSeoClient } from '@/lib/seoSync';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// GET /api/seo/oauth/google/callback?code=&state=
// Exchanges the auth code, discovers the GA4 property + Search Console site,
// and stores the tokens against the client's ga4 / search_console integrations.
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const origin = url.origin;
  const back = (q: string) => NextResponse.redirect(`${origin}/admin-crm/seo-clients?${q}`);

  if (!googleConfigured()) return back('google=not_configured');

  const oauthError = url.searchParams.get('error');
  if (oauthError) return back(`google=${encodeURIComponent(oauthError)}`);

  const code = url.searchParams.get('code');
  const state = await verifyState(url.searchParams.get('state'));
  if (!code || !state) return back('google=invalid_state');

  const clientId = state.clientId;

  const tokens = await exchangeGoogleCode(origin, code);
  if (!tokens?.access_token) return back('google=exchange_failed');

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  // Keep an existing refresh token if Google didn't return a new one.
  const { data: existing } = await supabaseAdmin
    .from('seo_integrations')
    .select('provider, credentials')
    .eq('seo_client_id', clientId);
  const existingRefresh =
    existing?.find((i) => i?.credentials?.refresh_token)?.credentials?.refresh_token || null;
  const refreshToken = tokens.refresh_token || existingRefresh;

  const { email, ga4PropertyId, siteUrl, ga4Properties, gscSites, reasons } =
    await discoverGoogleAccount(tokens.access_token);

  const base = {
    access_token: tokens.access_token,
    refresh_token: refreshToken,
    expiry: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    scope: tokens.scope || null,
    email,
    connected_at: new Date().toISOString(),
  };

  const rows = [
    {
      seo_client_id: clientId,
      provider: 'ga4',
      label: 'Google Analytics 4',
      // Keep the full list so the admin can switch property from the API-keys screen.
      credentials: { ...base, property_id: ga4PropertyId, available_properties: ga4Properties },
      status: ga4PropertyId ? 'connected' : 'error',
      last_synced_at: null as string | null,
    },
    {
      seo_client_id: clientId,
      provider: 'search_console',
      label: 'Google Search Console',
      credentials: { ...base, site_url: siteUrl, available_sites: gscSites },
      status: siteUrl ? 'connected' : 'error',
      last_synced_at: null as string | null,
    },
  ];

  const { error } = await supabaseAdmin
    .from('seo_integrations')
    .upsert(rows, { onConflict: 'seo_client_id,provider' });
  if (error) {
    console.error('[seo/oauth/google] failed to store integration:', error);
    return back('google=save_failed');
  }

  // Sync immediately so the dashboard fills in right after connecting.
  const { data: clientRow } = await supabaseAdmin
    .from('seo_clients')
    .select('id, slug, name')
    .eq('id', clientId)
    .maybeSingle();
  if (clientRow) {
    try {
      await syncSeoClient(supabaseAdmin, clientRow);
    } catch (e) {
      console.error('[seo/oauth/google] initial sync failed:', e);
    }
  }

  const missing: string[] = [];
  if (!ga4PropertyId) missing.push('ga4');
  if (!siteUrl) missing.push('search_console');

  // Pass the underlying API reason back to the admin UI so a failure is
  // diagnosable (disabled API, missing permission, empty account, ...).
  const why = [reasons.ga4, reasons.gsc].filter(Boolean).join(' | ');
  if (why) console.error('[seo/oauth/google] discovery:', why);

  if (!missing.length) return back('google=connected');
  return back(
    `google=connected&missing=${missing.join(',')}${why ? `&why=${encodeURIComponent(why)}` : ''}`
  );
}
