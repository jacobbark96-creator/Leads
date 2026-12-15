import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireSeoAdmin } from '@/lib/seoAdminAuth';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

const DEFAULT_PASSWORD = 'Admin123';

const slugify = (input: string) =>
  String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

const getAdmin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

// GET /api/seo/clients  -> list all dashboards (+ linked integrations)
export async function GET(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  const supabaseAdmin = getAdmin();

  const FULL =
    'id, slug, name, company_name, contact_email, website, logo_url, accent_color, ingest_token, is_active, report_enabled, report_frequency, report_recipients, white_label_name, white_label_tagline, report_last_sent_at, created_at, updated_at';
  const BASE =
    'id, slug, name, company_name, contact_email, website, logo_url, accent_color, ingest_token, is_active, created_at, updated_at';

  let clients: any[] | null = null;
  let error: any = null;

  {
    const res = await supabaseAdmin
      .from('seo_clients')
      .select(FULL)
      .order('created_at', { ascending: false });
    clients = res.data;
    error = res.error;
  }

  // Tolerate the report-settings migration not being applied yet.
  if (error) {
    const fallback = await supabaseAdmin
      .from('seo_clients')
      .select(BASE)
      .order('created_at', { ascending: false });
    clients = fallback.data;
    error = fallback.error;
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ids = (clients || []).map((c) => c.id);
  let integrations: any[] = [];
  if (ids.length) {
    const { data } = await supabaseAdmin
      .from('seo_integrations')
      .select('id, seo_client_id, provider, label, status, last_synced_at, credentials')
      .in('seo_client_id', ids);
    // Surface why a provider failed without ever sending tokens to the browser.
    integrations = (data || []).map((i: any) => ({
      id: i.id,
      seo_client_id: i.seo_client_id,
      provider: i.provider,
      label: i.label,
      status: i.status,
      last_synced_at: i.last_synced_at,
      last_error: i.credentials?.last_sync_error || null,
    }));
  }

  return NextResponse.json({
    clients: (clients || []).map((c) => ({
      ...c,
      integrations: integrations.filter((i) => i.seo_client_id === c.id),
    })),
  });
}

// POST /api/seo/clients -> create a dashboard
export async function POST(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json();
    const name = String(body?.name || '').trim();
    if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 });

    const slug = slugify(body?.slug || name);
    if (!slug) return NextResponse.json({ error: 'A valid link slug is required' }, { status: 400 });

    const supabaseAdmin = getAdmin();

    const { data: created, error } = await supabaseAdmin
      .from('seo_clients')
      .insert({
        slug,
        name,
        company_name: body?.company_name || null,
        contact_email: body?.contact_email || null,
        website: body?.website || null,
        logo_url: body?.logo_url || null,
        accent_color: body?.accent_color || '#2563eb',
        white_label_name: body?.white_label_name || null,
        white_label_tagline: body?.white_label_tagline || null,
        report_enabled: body?.report_enabled ?? false,
        report_frequency: body?.report_frequency || 'monthly',
        report_recipients: Array.isArray(body?.report_recipients) ? body.report_recipients : [],
        // Placeholder; replaced immediately by the bcrypt hash below.
        password_hash: 'pending',
        is_active: body?.is_active ?? true,
      })
      .select('id, slug')
      .single();

    if (error) {
      if (error.code === '23505') {
        return NextResponse.json({ error: `The link "/${slug}" is already in use` }, { status: 409 });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const password = String(body?.password || DEFAULT_PASSWORD);
    await supabaseAdmin.rpc('seo_set_password', { p_client_id: created.id, p_password: password });

    return NextResponse.json({ success: true, client: created });
  } catch (err: any) {
    console.error('API Error POST /api/seo/clients:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/seo/clients -> update a dashboard (and optionally its password)
export async function PATCH(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json();
    const id = body?.id;
    if (!id) return NextResponse.json({ error: 'Missing client id' }, { status: 400 });

    const supabaseAdmin = getAdmin();
    const update: Record<string, any> = {};
    for (const key of [
      'name', 'company_name', 'contact_email', 'website', 'logo_url', 'accent_color', 'is_active',
      'report_enabled', 'report_frequency', 'report_recipients', 'white_label_name', 'white_label_tagline',
    ]) {
      if (key in body) update[key] = body[key];
    }
    if (body?.slug) update.slug = slugify(body.slug);

    if (Object.keys(update).length) {
      let res = await supabaseAdmin.from('seo_clients').update(update).eq('id', id);
      // If the report-settings migration isn't applied yet, retry without the
      // new columns so core edits still save.
      if (res.error?.code === '42703') {
        const REPORT_KEYS = ['report_enabled', 'report_frequency', 'report_recipients', 'white_label_name', 'white_label_tagline'];
        for (const k of REPORT_KEYS) delete update[k];
        if (Object.keys(update).length) {
          res = await supabaseAdmin.from('seo_clients').update(update).eq('id', id);
        } else {
          res = { error: null } as any;
        }
      }
      if (res.error) {
        if (res.error.code === '23505') {
          return NextResponse.json({ error: 'That link slug is already in use' }, { status: 409 });
        }
        return NextResponse.json({ error: res.error.message }, { status: 500 });
      }
    }

    if (body?.password) {
      const { error } = await supabaseAdmin.rpc('seo_set_password', {
        p_client_id: id,
        p_password: String(body.password),
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (body?.regenerate_token) {
      const { error } = await supabaseAdmin
        .from('seo_clients')
        .update({ ingest_token: crypto.randomUUID().replace(/-/g, '') })
        .eq('id', id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('API Error PATCH /api/seo/clients:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/seo/clients?id=... -> remove a dashboard (cascades metrics/keywords/integrations)
export async function DELETE(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing client id' }, { status: 400 });

  const supabaseAdmin = getAdmin();
  const { error } = await supabaseAdmin.from('seo_clients').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ success: true });
}
