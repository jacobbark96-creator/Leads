import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { seoCookieName, verifySeoToken } from '@/lib/seoAuth';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// GET /api/seo/session?slug=closecooper
// Returns whether the visitor holds a valid session for this dashboard.
export async function GET(req: NextRequest) {
  try {
    const slug = req.nextUrl.searchParams.get('slug')?.toLowerCase();
    if (!slug) {
      return NextResponse.json({ authenticated: false });
    }

    const clientId = await verifySeoToken(req.cookies.get(seoCookieName(slug))?.value);
    if (!clientId) {
      return NextResponse.json({ authenticated: false });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: client } = await supabaseAdmin
      .from('seo_clients')
      .select('id, slug, name, company_name, contact_email, website, logo_url, accent_color')
      .eq('id', clientId)
      .eq('slug', slug)
      .eq('is_active', true)
      .maybeSingle();

    if (!client) {
      return NextResponse.json({ authenticated: false });
    }

    return NextResponse.json({ authenticated: true, client });
  } catch (err) {
    console.error('API Error /api/seo/session:', err);
    return NextResponse.json({ authenticated: false });
  }
}
