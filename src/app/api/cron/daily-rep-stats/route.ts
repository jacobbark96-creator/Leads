import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// The business runs on UK time, so the day boundary and the 18:00 cutoff are
// both Europe/London wall-clock instants, never the server's own timezone.
const UK_TZ = 'Europe/London';
// Pinning the cutoff to a fixed UK hour is what makes re-runs idempotent: a run
// at 17:00 UTC and a run at 18:00 UTC compute the same 00:00–18:00 window.
const CUTOFF_HOUR = 18;

function tzOffsetMs(date: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) if (part.type !== 'literal') p[part.type] = part.value;
  const asUTC = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUTC - date.getTime();
}

// The absolute instant of a UK wall-clock Y/M/D H:00.
function ukInstant(y: number, m: number, d: number, hour = 0): Date {
  const guess = Date.UTC(y, m - 1, d, hour, 0, 0);
  return new Date(guess - tzOffsetMs(new Date(guess), UK_TZ));
}

function ukYmd(date: Date): [number, number, number] {
  const dtf = new Intl.DateTimeFormat('en-CA', { timeZone: UK_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const [y, m, d] = dtf.format(date).split('-').map(Number);
  return [y, m, d];
}

const pad = (n: number) => String(n).padStart(2, '0');
const formatDuration = (seconds: number) => `${Math.floor(seconds / 60)}m ${seconds % 60}s`;

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL || '',
      process.env.SUPABASE_SERVICE_ROLE_KEY || ''
    );

    // Window = UK 00:00 today → UK 18:00 today.
    const now = new Date();
    const [y, m, d] = ukYmd(now);
    const dateStr = `${y}-${pad(m)}-${pad(d)}`;
    const dayStart = ukInstant(y, m, d, 0);
    const cutoff = ukInstant(y, m, d, CUTOFF_HOUR);
    const startISO = dayStart.toISOString();
    const endISO = cutoff.toISOString();

    // Paginated reads so a busy day can't be silently truncated at 1000 rows.
    // Ordering by a unique-ish column keeps the pages deterministic.
    const fetchAll = async (table: string, columns: string, orderBy: string, apply: (q: any) => any) => {
      const pageSize = 1000;
      const rows: any[] = [];
      for (let from = 0; from < 30000; from += pageSize) {
        const { data, error } = await apply(supabase.from(table).select(columns))
          .order(orderBy, { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < pageSize) break;
      }
      return rows;
    };

    // 1. Every rep gets a row, even the ones with no activity, so the table shape
    //    stays stable day to day.
    const { data: reps, error: repsError } = await supabase
      .from('users')
      .select('id, name')
      .eq('role', 'rep');
    if (repsError) throw repsError;

    // 2. Qualified & sold leads come from stage-change activities in the window.
    //    Qualified rows carry the acting rep in user_id; sold rows are written with
    //    a NULL user_id, so they're attributed via the lead's assigned_to below.
    const acts = await fetchAll(
      'activities',
      'lead_id, user_id, activity_type',
      'created_at',
      (q: any) => q.in('activity_type', ['qualified', 'sold']).gte('created_at', startISO).lte('created_at', endISO)
    );

    const qualifiedByUser = new Map<string, Set<string>>();
    const soldLeadIds = new Set<string>();
    for (const a of acts) {
      if (!a.lead_id) continue;
      if (a.activity_type === 'qualified' && a.user_id) {
        if (!qualifiedByUser.has(a.user_id)) qualifiedByUser.set(a.user_id, new Set());
        qualifiedByUser.get(a.user_id)!.add(a.lead_id);
      } else if (a.activity_type === 'sold') {
        soldLeadIds.add(a.lead_id);
      }
    }

    const soldByUser = new Map<string, number>();
    const soldIds = Array.from(soldLeadIds);
    for (let i = 0; i < soldIds.length; i += 200) {
      const chunk = soldIds.slice(i, i + 200);
      const { data: leads, error } = await supabase.from('leads').select('id, assigned_to').in('id', chunk);
      if (error) throw error;
      (leads || []).forEach((l: any) => {
        if (!l.assigned_to) return;
        soldByUser.set(l.assigned_to, (soldByUser.get(l.assigned_to) || 0) + 1);
      });
    }

    // 3. Sat & refunded come from the tracking table populated by DB triggers.
    const events = await fetchAll(
      'rep_stat_events',
      'user_id, event_type',
      'occurred_at',
      (q: any) => q.gte('occurred_at', startISO).lte('occurred_at', endISO)
    );
    const satByUser = new Map<string, number>();
    const refundedByUser = new Map<string, number>();
    for (const e of events) {
      if (!e.user_id) continue;
      const target = e.event_type === 'sat' ? satByUser : refundedByUser;
      target.set(e.user_id, (target.get(e.user_id) || 0) + 1);
    }

    // 4. Dials & average call time are computed live from Twilio via the existing
    //    monitoring endpoint, then re-filtered to the exact UK window (its own
    //    `today` filter uses the server's timezone, which isn't UK on the edge).
    let monitoringReps: any[] = [];
    try {
      const origin = new URL(req.url).origin;
      const res = await fetch(`${origin}/api/twilio/monitoring?dateRange=today`);
      if (res.ok) monitoringReps = (await res.json()).representatives || [];
    } catch (err) {
      console.error('Failed to fetch Twilio monitoring for rep stats:', err);
    }

    const callStats = new Map<string, { dials: number; seconds: number }>();
    monitoringReps.forEach((rep: any) => {
      (rep.logs || []).forEach((log: any) => {
        if (!log.time) return;
        const t = new Date(log.time).getTime();
        if (t < dayStart.getTime() || t > cutoff.getTime()) return;
        const cur = callStats.get(rep.id) || { dials: 0, seconds: 0 };
        cur.dials += 1;
        cur.seconds += Number(log.duration) || 0;
        callStats.set(rep.id, cur);
      });
    });

    // 5. Assemble one row per rep.
    const rows = (reps || []).map((rep: any) => {
      const calls = callStats.get(rep.id);
      const dials = calls?.dials || 0;
      const avgSeconds = dials ? Math.floor((calls!.seconds) / dials) : 0;
      return {
        user: rep.name || 'Unnamed rep',
        dials,
        avgCallTime: formatDuration(avgSeconds),
        qualified: qualifiedByUser.get(rep.id)?.size || 0,
        sold: soldByUser.get(rep.id) || 0,
        sat: satByUser.get(rep.id) || 0,
        refunded: refundedByUser.get(rep.id) || 0,
      };
    }).sort((a, b) => b.dials - a.dials);

    const payload = { date: dateStr, rows };

    const webhookUrl = process.env.GOOGLE_SHEETS_REP_STATS_WEBHOOK_URL;
    if (!webhookUrl) {
      console.warn('Missing GOOGLE_SHEETS_REP_STATS_WEBHOOK_URL environment variable');
      return NextResponse.json({ success: false, warning: 'Webhook URL not configured', ...payload });
    }

    const sheetRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!sheetRes.ok) {
      throw new Error(`Google Sheets responded with status: ${sheetRes.status}`);
    }

    return NextResponse.json({ success: true, ...payload });
  } catch (error: any) {
    console.error('Daily rep stats job failed:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
