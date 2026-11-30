import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { requireSeoAdmin } from '@/lib/seoAdminAuth';
import { loadSeoReportData, renderSeoReportEmail } from '@/lib/seoReport';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// POST /api/seo/report  { id, to?: string[] }
// Admin action: build and email a white-label report for one dashboard.
export async function POST(req: NextRequest) {
  const denied = await requireSeoAdmin(req);
  if (denied) return denied;

  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ error: 'RESEND_API_KEY not configured' }, { status: 500 });
  }

  try {
    const { id, to } = await req.json();
    if (!id) return NextResponse.json({ error: 'Missing client id' }, { status: 400 });

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: client } = await supabaseAdmin
      .from('seo_clients')
      .select('id, slug, name, company_name, contact_email, website, logo_url, accent_color, white_label_name, white_label_tagline, report_recipients')
      .eq('id', id)
      .maybeSingle();
    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });

    const recipients: string[] = (Array.isArray(to) && to.length
      ? to
      : (client.report_recipients || []).length
      ? client.report_recipients
      : [client.contact_email]
    ).filter(Boolean);

    if (!recipients.length) {
      return NextResponse.json({ error: 'No recipients — add one to the dashboard settings' }, { status: 400 });
    }

    const data = await loadSeoReportData(supabaseAdmin, client as any);
    const { subject, html } = renderSeoReportEmail(data);

    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: `${client.white_label_name || client.name} <${process.env.RESEND_FROM_EMAIL || 'onboarding@openlead.co.uk'}>`,
      to: recipients,
      subject,
      html,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await supabaseAdmin
      .from('seo_clients')
      .update({ report_last_sent_at: new Date().toISOString() })
      .eq('id', client.id);

    return NextResponse.json({ success: true, sent: recipients });
  } catch (err: any) {
    console.error('API Error POST /api/seo/report:', err);
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 });
  }
}
