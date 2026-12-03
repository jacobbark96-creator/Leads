import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { summarizeRepCoaching } from '@/lib/callSummary';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// Serve a cached rep-level summary within this window to avoid re-running the
// (paid) Gemini aggregation on every tab open.
const CACHE_HOURS = 6;
// Cap how many per-call coaching notes feed one rep summary.
const MAX_CALLS = 60;
const MANAGER_ROLES = ['admin', 'super_admin'];

// GET /api/coaching/rep-summary?userId=<uuid>&days=30[&force=1]
//   Reps may only read their own summary; managers (admin/super_admin) may read
//   any rep's. Generates and caches the summary on demand.
export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const url = new URL(req.url);
    const requestedUserId = url.searchParams.get('userId') || user.id;

    if (requestedUserId !== user.id) {
      const { data: caller } = await supabaseAdmin
        .from('users')
        .select('role')
        .eq('id', user.id)
        .maybeSingle();

      if (!caller || !MANAGER_ROLES.includes(caller.role)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const daysParam = parseInt(url.searchParams.get('days') || '30', 10);
    const days = Math.min(Math.max(Number.isNaN(daysParam) ? 30 : daysParam, 1), 90);
    const force = url.searchParams.get('force') === '1';

    // --- Serve a fresh cached summary when available ---
    const { data: cached } = await supabaseAdmin
      .from('rep_coaching_summaries')
      .select('summary, call_count, generated_at')
      .eq('user_id', requestedUserId)
      .maybeSingle();

    if (cached && !force && cached.generated_at) {
      const ageMs = Date.now() - new Date(cached.generated_at).getTime();
      if (ageMs >= 0 && ageMs < CACHE_HOURS * 60 * 60 * 1000) {
        return NextResponse.json({
          summary: cached.summary,
          callCount: cached.call_count || 0,
          generatedAt: cached.generated_at,
          cached: true,
        });
      }
    }

    // --- Gather the rep's per-call coaching for the period ---
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const { data: notes, error } = await supabaseAdmin
      .from('lead_notes')
      .select('coaching_summary')
      .eq('user_id', requestedUserId)
      .not('coaching_summary', 'is', null)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(MAX_CALLS);

    if (error) {
      console.error('rep-summary: failed to load coaching notes', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const summaries = ((notes || []) as Array<{ coaching_summary: string | null }>)
      .map((n) => n.coaching_summary)
      .filter((s): s is string => Boolean(s && s.trim()));

    if (summaries.length === 0) {
      return NextResponse.json({ summary: null, callCount: 0, generatedAt: null, cached: false });
    }

    // --- Generate and cache ---
    const summary = await summarizeRepCoaching(summaries);
    const generatedAt = new Date().toISOString();

    await supabaseAdmin.from('rep_coaching_summaries').upsert(
      {
        user_id: requestedUserId,
        period_days: days,
        summary,
        call_count: summaries.length,
        status: summary ? 'done' : 'failed',
        generated_at: generatedAt,
        updated_at: generatedAt,
      },
      { onConflict: 'user_id' }
    );

    return NextResponse.json({
      summary,
      callCount: summaries.length,
      generatedAt,
      cached: false,
    });
  } catch (error: any) {
    console.error('Error in rep-summary endpoint:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
