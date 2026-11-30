import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { seoCookieName, verifySeoToken } from '@/lib/seoAuth';
import { fetchGa4Realtime } from '@/lib/ga4';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// GET /api/seo/realtime?slug=closecooper
// Live "active users right now" for the dashboard header widget.
// Order of preference: live GA4 Data API -> last stored snapshot -> simulated.
export async function GET(req: NextRequest) {
  try {
    const slug = req.nextUrl.searchParams.get('slug')?.toLowerCase();
    if (!slug) return NextResponse.json({ error: 'Missing slug' }, { status: 400 });

    const clientId = await verifySeoToken(req.cookies.get(seoCookieName(slug))?.value);
    if (!clientId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: client } = await supabaseAdmin
      .from('seo_clients')
      .select('id, slug')
      .eq('id', clientId)
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle();
    if (!client) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // 1) Try live GA4.
    const { data: integration } = await supabaseAdmin
      .from('seo_integrations')
      .select('credentials, status')
      .eq('seo_client_id', client.id)
      .eq('provider', 'ga4')
      .maybeSingle();

    let payload: { activeUsers: number; topPages: { path: string; users: number }[]; source: string } | null = null;

    if (integration?.status === 'connected' && integration.credentials) {
      const live = await fetchGa4Realtime(integration.credentials as any);
      if (live) {
        payload = { activeUsers: live.activeUsers, topPages: live.topPages, source: 'ga4' };
      }
    }

    // 2) Fall back to the last stored snapshot.
    if (!payload) {
      const { data: snapshot } = await supabaseAdmin
        .from('seo_realtime')
        .select('active_users, top_pages, source')
        .eq('seo_client_id', client.id)
        .maybeSingle();
      if (snapshot) {
        payload = {
          activeUsers: snapshot.active_users ?? 0,
          topPages: Array.isArray(snapshot.top_pages) ? (snapshot.top_pages as any) : [],
          source: snapshot.source || 'snapshot',
        };
      }
    }

    // 3) Last resort: a smooth simulated value so the widget is never broken.
    if (!payload) {
      const t = Date.now() / 1000;
      const simulated = Math.max(0, Math.round(26 + 14 * Math.sin(t / 90) + 7 * Math.sin(t / 23)));
      payload = { activeUsers: simulated, topPages: [], source: 'simulated' };
    }

    // Best-effort cache write (ignore failures — the table may not exist yet).
    try {
      await supabaseAdmin.from('seo_realtime').upsert(
        {
          seo_client_id: client.id,
          active_users: payload.activeUsers,
          top_pages: payload.topPages,
          source: payload.source,
          captured_at: new Date().toISOString(),
        },
        { onConflict: 'seo_client_id' }
      );
    } catch {
      /* non-fatal */
    }

    return NextResponse.json({
      activeUsers: payload.activeUsers,
      topPages: payload.topPages,
      source: payload.source,
      capturedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('API Error /api/seo/realtime:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
