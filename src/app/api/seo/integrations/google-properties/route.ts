import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireSeoAdmin } from '@/lib/seoAdminAuth';
import { discoverGoogleAccount, refreshGoogleToken } from '@/lib/seoGoogleOAuth';
import { syncSeoClient } from '@/lib/seoSync';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

const getAdmin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

type Creds = Record<string, any>;

// GET /api/seo/integrations/google-properties?clientId=...
// Lists every GA4 property + Search Console site the connected Google account can
// see, alongside whichever one is currently selected for this client. The account
// usually holds several of each, so the admin picks the right one per client.
export async function GET(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  const clientId = req.nextUrl.searchParams.get('clientId');
  if (!clientId) return NextResponse.json({ error: 'clientId is required' }, { status: 400 });

  const sb = getAdmin();
  const { data: rows, error } = await sb
    .from('seo_integrations')
    .select('provider, credentials')
    .eq('seo_client_id', clientId)
    .in('provider', ['ga4', 'search_console']);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ga4Row = rows?.find((r) => r.provider === 'ga4');
  const gscRow = rows?.find((r) => r.provider === 'search_console');
  const ga4Creds: Creds = (ga4Row?.credentials as Creds) || {};
  const gscCreds: Creds = (gscRow?.credentials as Creds) || {};
  const refreshToken = ga4Creds.refresh_token || gscCreds.refresh_token;

  if (!refreshToken) {
    return NextResponse.json({ error: 'Google is not connected for this client yet.' }, { status: 400 });
  }

  // Reuse the stored access token while it is still valid, otherwise refresh and
  // persist the new one on both integration rows.
  let accessToken: string | undefined = ga4Creds.access_token || gscCreds.access_token;
  const expiry = Number(ga4Creds.expiry || gscCreds.expiry || 0);
  if (!accessToken || !expiry || Date.now() > expiry - 60_000) {
    try {
      const tokens = await refreshGoogleToken(refreshToken);
      accessToken = tokens.access_token;
      const updated = {
        access_token: tokens.access_token,
        expiry: Date.now() + (tokens.expires_in ?? 3600) * 1000,
      };
      await Promise.all(
        (rows || []).map((r) =>
          sb
            .from('seo_integrations')
            .update({ credentials: { ...((r.credentials as Creds) || {}), ...updated } })
            .eq('seo_client_id', clientId)
            .eq('provider', r.provider)
        )
      );
    } catch (e: any) {
      return NextResponse.json(
        { error: e?.message || 'Could not refresh Google access — reconnect Google.' },
        { status: 400 }
      );
    }
  }

  const discovery = await discoverGoogleAccount(accessToken!);

  // Prefer the live lists; fall back to what was cached at connect time so the
  // picker still works if the Google API is temporarily unavailable.
  const ga4Options = discovery.ga4Properties.length
    ? discovery.ga4Properties
    : (ga4Creds.available_properties as any[]) || [];
  const gscOptions = discovery.gscSites.length
    ? discovery.gscSites
    : (gscCreds.available_sites as any[]) || [];

  return NextResponse.json({
    email: discovery.email || ga4Creds.email || null,
    ga4: {
      selected: (ga4Creds.property_id as string | null) || null,
      options: ga4Options,
      reason: discovery.reasons.ga4,
    },
    gsc: {
      selected: (gscCreds.site_url as string | null) || null,
      options: gscOptions,
      reason: discovery.reasons.gsc,
    },
  });
}

// POST /api/seo/integrations/google-properties
// body: { seo_client_id, provider: 'ga4' | 'search_console', value }
// Persists the chosen property id (ga4) or site url (search_console) against the
// client's integration, then re-syncs so the dashboard reflects it immediately.
export async function POST(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json();
    const { seo_client_id, provider, value } = body || {};
    if (!seo_client_id || !['ga4', 'search_console'].includes(provider)) {
      return NextResponse.json({ error: 'seo_client_id and a valid provider are required' }, { status: 400 });
    }
    if (!value || typeof value !== 'string') {
      return NextResponse.json({ error: 'value is required' }, { status: 400 });
    }

    const sb = getAdmin();
    const { data: row, error: readError } = await sb
      .from('seo_integrations')
      .select('credentials')
      .eq('seo_client_id', seo_client_id)
      .eq('provider', provider)
      .maybeSingle();
    if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });
    if (!row) return NextResponse.json({ error: 'Connect Google first.' }, { status: 404 });

    const creds: Creds = { ...((row.credentials as Creds) || {}) };
    if (provider === 'ga4') creds.property_id = value;
    else creds.site_url = value;

    const { error } = await sb
      .from('seo_integrations')
      .update({ credentials: creds, status: 'connected' })
      .eq('seo_client_id', seo_client_id)
      .eq('provider', provider);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    // Pull data for the newly chosen property/site straight away.
    const { data: clientRow } = await sb
      .from('seo_clients')
      .select('id, slug, name')
      .eq('id', seo_client_id)
      .maybeSingle();
    if (clientRow) {
      try {
        await syncSeoClient(sb, clientRow);
      } catch (e) {
        console.error('[seo/google-properties] sync after select failed:', e);
      }
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('API Error POST /api/seo/integrations/google-properties:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
