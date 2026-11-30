import { NextRequest, NextResponse } from 'next/server';
import { seoCookieName } from '@/lib/seoAuth';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// POST /api/seo/logout  { slug }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const slug = body?.slug ? String(body.slug).toLowerCase() : null;

  const res = NextResponse.json({ success: true });
  if (slug) {
    res.cookies.set(seoCookieName(slug), '', { path: '/', maxAge: 0 });
  }
  return res;
}
