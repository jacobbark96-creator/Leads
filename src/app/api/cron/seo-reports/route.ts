import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { loadSeoReportData, renderSeoReportEmail } from '@/lib/seoReport';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// GET /api/cron/seo-reports            -> send to every client with report_enabled
// GET /api/cron/seo-reports?clientId=  -> send a single client's report
// Protected by CRON_SECRET (same convention as the other cron routes).
export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ error: 'RESEND_API_KEY not configured' }, { status: 500 });
  }

  const url = new URL(req.url);
  const clientId = url.searchParams.get('clientId');

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );
  const resend = new Resend(process.env.RESEND_API_KEY);
  const from = process.env.RESEND_FROM_EMAIL || 'onboarding@openlead.co.uk';

  let query = supabaseAdmin
    .from('seo_clients')
    .select('id, slug, name, company_name, contact_email, website, logo_url, accent_color, white_label_name, white_label_tagline, report_recipients')
    .eq('is_active', true);

  if (clientId) {
    query = query.eq('id', clientId);
  } else {
    query = query.eq('report_enabled', true);
  }

  const { data: clients, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results: { slug: string; sent: boolean; to?: string[]; error?: string }[] = [];

  for (const client of clients || []) {
    const recipients: string[] = (client.report_recipients || []).filter(Boolean);
    if (!recipients.length) {
      results.push({ slug: client.slug, sent: false, error: 'No recipients configured' });
      continue;
    }

    try {
      const data = await loadSeoReportData(supabaseAdmin, client as any);
      const { subject, html } = renderSeoReportEmail(data);

      const { error: sendErr } = await resend.emails.send({
        from: `${client.white_label_name || client.name} <${from}>`,
        to: recipients,
        subject,
        html,
      });
      if (sendErr) throw new Error(sendErr.message);

      await supabaseAdmin
        .from('seo_clients')
        .update({ report_last_sent_at: new Date().toISOString() })
        .eq('id', client.id);

      results.push({ slug: client.slug, sent: true, to: recipients });
    } catch (e: any) {
      console.error(`SEO report failed for ${client.slug}:`, e);
      results.push({ slug: client.slug, sent: false, error: e?.message });
    }
  }

  return NextResponse.json({
    success: true,
    processed: results.length,
    sent: results.filter((r) => r.sent).length,
    results,
  });
}
