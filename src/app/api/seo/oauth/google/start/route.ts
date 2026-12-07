import { NextRequest, NextResponse } from 'next/server';
import { requireSeoAdmin } from '@/lib/seoAdminAuth';
import { googleAuthUrl, googleConfigured, signState } from '@/lib/seoGoogleOAuth';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// POST /api/seo/oauth/google/start
// Admin-only. Body: { seo_client_id }
// Returns { url } — the Google consent URL the admin browser should be sent to.
export async function POST(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  if (!googleConfigured()) {
    return NextResponse.json({ error: 'Google OAuth is not configured (NEXT_PUBLIC_GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)' }, { status: 500 });
  }

  const body = await req.json().catch(() => ({}));
  const seoClientId = body?.seo_client_id;
  if (!seoClientId) {
    return NextResponse.json({ error: 'Missing seo_client_id' }, { status: 400 });
  }

  const state = await signState({ clientId: String(seoClientId), ts: Date.now() });
  return NextResponse.json({ url: googleAuthUrl(req.nextUrl.origin, state) });
}
