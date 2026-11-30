import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { signSeoToken, seoCookieName } from '@/lib/seoAuth';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// POST /api/seo/verify  { slug, password }
// Verifies the client password (bcrypt via pgcrypto) and issues the session cookie.
export async function POST(req: NextRequest) {
  try {
    const { slug, password } = await req.json();

    if (!slug || !password) {
      return NextResponse.json({ error: 'Missing slug or password' }, { status: 400 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data, error } = await supabaseAdmin.rpc('seo_verify_password', {
      p_slug: String(slug).toLowerCase(),
      p_password: password,
    });

    if (error) {
      console.error('seo_verify_password error:', error);
      return NextResponse.json({ error: 'Verification failed' }, { status: 500 });
    }

    const client = Array.isArray(data) ? data[0] : data;
    if (!client) {
      return NextResponse.json({ error: 'Incorrect password' }, { status: 401 });
    }

    const token = await signSeoToken(client.id);
    const res = NextResponse.json({ success: true, client });
    res.cookies.set(seoCookieName(client.slug), token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  } catch (err) {
    console.error('API Error /api/seo/verify:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
