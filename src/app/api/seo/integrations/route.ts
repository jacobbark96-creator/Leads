import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireSeoAdmin } from '@/lib/seoAdminAuth';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

const getAdmin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

// POST /api/seo/integrations -> link/update an API key for a dashboard
// body: { seo_client_id, provider, label?, credentials?, status? }
export async function POST(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json();
    const { seo_client_id, provider } = body || {};
    if (!seo_client_id || !provider) {
      return NextResponse.json({ error: 'seo_client_id and provider are required' }, { status: 400 });
    }

    const supabaseAdmin = getAdmin();
    const { error } = await supabaseAdmin.from('seo_integrations').upsert(
      {
        seo_client_id,
        provider,
        label: body?.label ?? null,
        credentials: body?.credentials ?? {},
        status: body?.status ?? 'connected',
        last_synced_at: body?.status === 'connected' ? new Date().toISOString() : null,
      },
      { onConflict: 'seo_client_id,provider' }
    );

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('API Error POST /api/seo/integrations:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/seo/integrations?id=...  OR  ?clientId=...&provider=...
export async function DELETE(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  const id = req.nextUrl.searchParams.get('id');
  const clientId = req.nextUrl.searchParams.get('clientId');
  const provider = req.nextUrl.searchParams.get('provider');

  const supabaseAdmin = getAdmin();
  let query = supabaseAdmin.from('seo_integrations').delete();
  if (id) {
    query = query.eq('id', id);
  } else if (clientId && provider) {
    query = query.eq('seo_client_id', clientId).eq('provider', provider);
  } else {
    return NextResponse.json({ error: 'Provide id, or clientId + provider' }, { status: 400 });
  }

  const { error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
