import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { parseCsv } from '@/lib/csv';

export const runtime = 'edge';

// Proxy for the "Daily Rep Stats" tab, which holds one row per rep per day.
// Google omits CORS headers on the published CSV export, so the client can't
// fetch it directly.
export async function GET(req: NextRequest) {
  try {
    const token = req.headers.get('Authorization')?.split(' ')[1];
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const url = process.env.GOOGLE_SHEETS_DAILY_CSV_URL;
    if (!url) {
      return NextResponse.json(
        { error: 'GOOGLE_SHEETS_DAILY_CSV_URL is not configured' },
        { status: 501 }
      );
    }

    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      return NextResponse.json(
        { error: `The published sheet responded with status ${res.status}` },
        { status: 502 }
      );
    }

    const rows = parseCsv(await res.text());
    const headers = rows.shift() ?? [];

    return NextResponse.json({ headers, rows, fetchedAt: new Date().toISOString() });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
