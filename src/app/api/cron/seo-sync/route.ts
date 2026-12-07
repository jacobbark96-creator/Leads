import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { syncSeoClient } from '@/lib/seoSync';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// GET /api/cron/seo-sync                 -> sync every active client
// GET /api/cron/seo-sync?clientId=<uuid> -> sync a single client (manual test)
// Protected by CRON_SECRET (same convention as the other cron routes).
export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );

  const url = new URL(req.url);
  const clientId = url.searchParams.get('clientId');

  let query = supabaseAdmin.from('seo_clients').select('id, slug, name').eq('is_active', true);
  if (clientId) query = query.eq('id', clientId);

  const { data: clients, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results: { slug: string; providers: Record<string, string> }[] = [];
  for (const client of clients || []) {
    const providers = await syncSeoClient(supabaseAdmin, client);
    results.push({ slug: client.slug, providers });
  }

  return NextResponse.json({
    success: true,
    processed: results.length,
    results,
    ranAt: new Date().toISOString(),
  });
}
