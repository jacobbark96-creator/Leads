import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { seoCookieName, verifySeoToken } from '@/lib/seoAuth';
import { loadSeoReportData, renderSeoReportEmail } from '@/lib/seoReport';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// GET /<slug>/report
// White-label, print-ready report for a dashboard. Reuses the exact same HTML
// as the email summary, then layers on a print toolbar so the client can save
// it as a PDF. Password-gated by the same session cookie as the dashboard.
export async function GET(req: NextRequest) {
  const slug = req.nextUrl.pathname.split('/').filter(Boolean)[0]?.toLowerCase();
  if (!slug) return NextResponse.redirect(new URL('/', req.url));

  const clientId = await verifySeoToken(req.cookies.get(seoCookieName(slug))?.value);
  if (!clientId) {
    // Not unlocked yet — bounce back to the dashboard's password gate.
    return NextResponse.redirect(new URL(`/${slug}`, req.url));
  }

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: client } = await supabaseAdmin
    .from('seo_clients')
    .select(
      'id, slug, name, company_name, contact_email, website, logo_url, accent_color, white_label_name, white_label_tagline'
    )
    .eq('id', clientId)
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle();

  if (!client) {
    return NextResponse.redirect(new URL(`/${slug}`, req.url));
  }

  const data = await loadSeoReportData(supabaseAdmin, client as any);
  const { html } = renderSeoReportEmail(data);

  const toolbar = `
  <style>
    @media print {
      .no-print { display: none !important; }
      body { background: #ffffff !important; }
      html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      @page { margin: 12mm; }
    }
    .no-print {
      position: fixed; top: 16px; right: 16px; z-index: 50; display: flex; gap: 8px;
      font-family: Arial, Helvetica, sans-serif;
    }
    .no-print button, .no-print a {
      border: 0; cursor: pointer; font-size: 12px; font-weight: 800; letter-spacing: 0.3px;
      padding: 10px 16px; border-radius: 10px; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;
    }
    .no-print .primary { background: #0f172a; color: #fff; }
    .no-print .ghost { background: #fff; color: #334155; border: 1px solid #e2e8f0; }
  </style>
  <div class="no-print">
    <a class="ghost" href="/${slug}">Back to dashboard</a>
    <button class="primary" onclick="window.print()">Download PDF</button>
  </div>`;

  const withToolbar = html.includes('</body>')
    ? html.replace('</body>', `${toolbar}</body>`)
    : `${html}${toolbar}`;

  return new NextResponse(withToolbar, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'Content-Disposition': `inline; filename="${slug}-report"`,
    },
  });
}
