import { NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { summarizeCallRecording, deriveCoachingFromSummary } from '@/lib/callSummary';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// How many call notes to summarise per table per run. Kept small because
// fetching + base64-ing audio is heavy and edge requests have limits.
const BATCH_PER_TABLE = 3;

interface CandidateNote {
  id: string;
  recording_url: string | null;
  content: string | null;
}

// Coaching is only generated for genuine conversations: calls that were
// answered and lasted longer than 30 seconds. Voicemails, missed calls and
// very short calls are not worth coaching.
function isCoachableCall(content: string | null | undefined): boolean {
  if (!content || !content.includes(': Answered (')) return false;
  const match = content.match(/(\d+)\s*seconds?/i);
  if (!match) return false;
  return parseInt(match[1], 10) > 30;
}

/**
 * Summarise a single call note and persist the result.
 * Writes ai_summary + status back onto the same note row.
 */
async function summariseNote(
  supabase: SupabaseClient,
  table: 'lead_notes' | 'contractor_notes',
  note: CandidateNote
): Promise<'done' | 'failed'> {
  if (!note.recording_url) {
    await supabase.from(table).update({ ai_summary_status: 'no_audio' }).eq('id', note.id);
    return 'failed';
  }

  await supabase.from(table).update({ ai_summary_status: 'processing' }).eq('id', note.id);

  const result = await summarizeCallRecording(note.recording_url);

  if (!result) {
    await supabase.from(table).update({ ai_summary_status: 'failed' }).eq('id', note.id);
    return 'failed';
  }

  const now = new Date().toISOString();
  const summaryUpdate: Record<string, unknown> = {
    ai_summary: result.summary,
    ai_summary_status: 'done',
    ai_summary_at: now,
  };

  // A fresh summary is new text for the Granularity extractor, so clear any
  // previous insights marker and let it be re-analysed. Only lead_notes carry
  // the insights columns (contractor_notes do not). Per-call coaching (used by
  // the Improvement Centre) is also stored on the note here.
  if (table === 'lead_notes') {
    summaryUpdate.insights_status = null;
    summaryUpdate.insights_at = null;
    if (result.coaching && isCoachableCall(note.content)) {
      summaryUpdate.coaching_summary = result.coaching;
      summaryUpdate.coaching_status = 'done';
      summaryUpdate.coaching_at = now;
    }
  }

  await supabase.from(table).update(summaryUpdate).eq('id', note.id);

  return 'done';
}

/**
 * Backfill coaching onto a call note that already has an AI summary but no
 * coaching yet. Text-only (no audio fetch), so it also works once the Twilio
 * recording has expired.
 */
async function backfillCoaching(
  supabase: SupabaseClient,
  note: { id: string; ai_summary: string | null; content: string | null }
): Promise<boolean> {
  // Only coach genuinely answered calls longer than 30 seconds.
  if (!isCoachableCall(note.content)) {
    await supabase.from('lead_notes').update({ coaching_status: 'skipped' }).eq('id', note.id);
    return false;
  }

  const summary = (note.ai_summary || '').trim();
  if (!summary) {
    await supabase.from('lead_notes').update({ coaching_status: 'skipped' }).eq('id', note.id);
    return false;
  }

  // No point coaching a voicemail / no-answer call.
  if (summary.toLowerCase().startsWith('no conversation')) {
    await supabase.from('lead_notes').update({ coaching_status: 'skipped' }).eq('id', note.id);
    return false;
  }

  await supabase.from('lead_notes').update({ coaching_status: 'processing' }).eq('id', note.id);

  const coaching = await deriveCoachingFromSummary(summary);
  if (!coaching) {
    await supabase.from('lead_notes').update({ coaching_status: 'failed' }).eq('id', note.id);
    return false;
  }

  await supabase
    .from('lead_notes')
    .update({
      coaching_summary: coaching,
      coaching_status: 'done',
      coaching_at: new Date().toISOString(),
    })
    .eq('id', note.id);

  return true;
}

// GET /api/cron/summarize-calls
//   - Batch mode (default): summarise any call notes still awaiting a summary.
//   - Single mode: ?noteId=<uuid>&table=lead|contractor  (used for immediate
//     processing straight after a recording is saved).
export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );

  const url = new URL(req.url);
  const noteId = url.searchParams.get('noteId');
  const tableParam = url.searchParams.get('table');

  let processed = 0;
  let failed = 0;
  let backfilled = 0;

  try {
    // --- Single note mode (immediate trigger) ---
    if (noteId && tableParam) {
      const table = tableParam === 'contractor' ? 'contractor_notes' : 'lead_notes';
      const { data: note } = await supabase
        .from(table)
        .select('id, recording_url, content')
        .eq('id', noteId)
        .maybeSingle();

      if (!note) {
        return NextResponse.json({ success: true, processed: 0, failed: 0, message: 'Note not found' });
      }

      const outcome = await summariseNote(supabase, table, note as CandidateNote);

      // Immediately extract Granularity insights from a freshly written summary
      // (lead notes only — contractor notes are not analysed). Best effort.
      if (outcome === 'done' && table === 'lead_notes') {
        const requestOrigin = new URL(req.url).origin;
        const origin =
          requestOrigin && !requestOrigin.includes('localhost')
            ? requestOrigin
            : process.env.NEXT_PUBLIC_APP_URL || 'https://openlead.co.uk';
        try {
          await fetch(`${origin}/api/cron/extract-insights?noteId=${noteId}`, {
            headers: { authorization: `Bearer ${process.env.CRON_SECRET || ''}` },
          });
        } catch {
          // Best effort — the batch extractor will pick this note up later.
        }
      }

      return NextResponse.json({
        success: true,
        processed: outcome === 'done' ? 1 : 0,
        failed: outcome === 'failed' ? 1 : 0,
      });
    }

    // --- Batch mode ---
    const tables: Array<'lead_notes' | 'contractor_notes'> = ['lead_notes', 'contractor_notes'];

    for (const table of tables) {
      const { data: candidates, error } = await supabase
        .from(table)
        .select('id, recording_url, content')
        .ilike('content', '📞 Call by %')
        .not('recording_url', 'is', null)
        .is('ai_summary', null)
        .or('ai_summary_status.is.null,ai_summary_status.eq.pending')
        .order('created_at', { ascending: false })
        .limit(BATCH_PER_TABLE);

      if (error) {
        console.error(`summarize-calls: failed to load candidates from ${table}`, error);
        continue;
      }

      for (const note of (candidates || []) as CandidateNote[]) {
        const outcome = await summariseNote(supabase, table, note);
        if (outcome === 'done') processed++;
        else failed++;
      }
    }

    // --- Coaching backfill (lead_notes only) ---
    // Calls summarised before coaching existed still need per-call coaching for
    // the Improvement Centre. Derive it from the stored summary (no audio).
    const { data: coachCandidates, error: coachError } = await supabase
      .from('lead_notes')
      .select('id, ai_summary, content')
      .ilike('content', '%: Answered (%')
      .not('ai_summary', 'is', null)
      .is('coaching_summary', null)
      .or('coaching_status.is.null,coaching_status.eq.pending')
      .order('created_at', { ascending: false })
      .limit(BATCH_PER_TABLE);

    if (coachError) {
      console.error('summarize-calls: failed to load coaching candidates', coachError);
    } else {
      for (const note of (coachCandidates || []) as Array<{ id: string; ai_summary: string | null; content: string | null }>) {
        const ok = await backfillCoaching(supabase, note);
        if (ok) backfilled++;
      }
    }

    return NextResponse.json({ success: true, processed, failed, backfilled });
  } catch (error: any) {
    console.error('Error in summarize-calls cron:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
