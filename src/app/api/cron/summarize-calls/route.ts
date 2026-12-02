import { NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { summarizeCallRecording } from '@/lib/callSummary';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// How many call notes to summarise per table per run. Kept small because
// fetching + base64-ing audio is heavy and edge requests have limits.
const BATCH_PER_TABLE = 3;

interface CandidateNote {
  id: string;
  recording_url: string | null;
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

  await supabase
    .from(table)
    .update({
      ai_summary: result.summary,
      ai_summary_status: 'done',
      ai_summary_at: new Date().toISOString(),
    })
    .eq('id', note.id);

  return 'done';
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

  try {
    // --- Single note mode (immediate trigger) ---
    if (noteId && tableParam) {
      const table = tableParam === 'contractor' ? 'contractor_notes' : 'lead_notes';
      const { data: note } = await supabase
        .from(table)
        .select('id, recording_url')
        .eq('id', noteId)
        .maybeSingle();

      if (!note) {
        return NextResponse.json({ success: true, processed: 0, failed: 0, message: 'Note not found' });
      }

      const outcome = await summariseNote(supabase, table, note as CandidateNote);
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
        .select('id, recording_url')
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

    return NextResponse.json({ success: true, processed, failed });
  } catch (error: any) {
    console.error('Error in summarize-calls cron:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
