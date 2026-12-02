import { NextResponse } from 'next/server';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { extractNoteInsights, NoteInsights } from '@/lib/insights';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// How many notes to analyse per run in batch mode. Kept modest: each note is one
// Gemini call. Backfill history by calling this endpoint repeatedly.
const DEFAULT_BATCH = 20;
const MAX_BATCH = 50;

interface CandidateNote {
  id: string;
  lead_id: string | null;
  user_id: string | null;
  ai_summary: string | null;
  created_at: string | null;
}

type Outcome = 'done' | 'failed' | 'skipped';

async function processNote(
  supabase: SupabaseClient,
  note: CandidateNote,
  leadType: string | null
): Promise<Outcome> {
  // Only AI call summaries are analysed. Rep-written notes are deliberately
  // ignored: a rep's own account of a call is not reliable evidence of what the
  // customer actually said.
  const summary = (note.ai_summary || '').trim();
  if (!summary) {
    await supabase.from('lead_notes').update({ insights_status: 'skipped' }).eq('id', note.id);
    return 'skipped';
  }

  const result: NoteInsights | null = await extractNoteInsights(summary);
  if (!result) {
    await supabase.from('lead_notes').update({ insights_status: 'failed' }).eq('id', note.id);
    return 'failed';
  }

  // Replace any previous rows for this note so re-runs stay idempotent.
  await supabase.from('lead_note_insights').delete().eq('note_id', note.id);

  if (result.topics.length > 0) {
    const rows = result.topics.map((t) => ({
      note_id: note.id,
      lead_id: note.lead_id,
      lead_type: leadType,
      rep_user_id: note.user_id,
      source: 'ai_summary',
      topic: t.topic,
      category: t.category,
      raw_phrase: t.raw_phrase,
      sentiment: t.sentiment,
      is_objection: t.is_objection,
      is_receptive: result.is_receptive,
      has_next_step: result.has_next_step,
      note_created_at: note.created_at,
    }));

    const { error } = await supabase.from('lead_note_insights').insert(rows);
    if (error) {
      console.error('extract-insights: failed to insert insights', note.id, error);
      await supabase.from('lead_notes').update({ insights_status: 'failed' }).eq('id', note.id);
      return 'failed';
    }
  }

  await supabase
    .from('lead_notes')
    .update({
      insights_status: 'done',
      insights_at: new Date().toISOString(),
      insights_receptive: result.is_receptive,
      insights_next_step: result.has_next_step,
    })
    .eq('id', note.id);

  return 'done';
}

async function loadLeadTypes(
  supabase: SupabaseClient,
  leadIds: string[]
): Promise<Record<string, string | null>> {
  const unique = Array.from(new Set(leadIds.filter(Boolean)));
  if (unique.length === 0) return {};

  const { data } = await supabase.from('leads').select('id, lead_type').in('id', unique);
  const map: Record<string, string | null> = {};
  for (const row of (data || []) as Array<{ id: string; lead_type: string | null }>) {
    map[row.id] = row.lead_type ?? null;
  }
  return map;
}

// GET /api/cron/extract-insights
//   - Batch mode (default): analyse the oldest notes still awaiting insights.
//   - Single mode: ?noteId=<uuid>  (used for immediate processing of one note).
//   - Backfill: ?limit=<1..50> to raise the batch size.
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

  try {
    // --- Single note mode ---
    if (noteId) {
      const { data: note } = await supabase
        .from('lead_notes')
        .select('id, lead_id, user_id, ai_summary, created_at')
        .eq('id', noteId)
        .maybeSingle();

      if (!note) {
        return NextResponse.json({ success: true, processed: 0, message: 'Note not found' });
      }

      const casted = note as CandidateNote;
      const types = await loadLeadTypes(supabase, casted.lead_id ? [casted.lead_id] : []);
      const outcome = await processNote(supabase, casted, casted.lead_id ? types[casted.lead_id] ?? null : null);

      return NextResponse.json({ success: true, outcome });
    }

    // --- Batch mode ---
    const limitParam = parseInt(url.searchParams.get('limit') || '', 10);
    const limit = Math.min(Math.max(Number.isNaN(limitParam) ? DEFAULT_BATCH : limitParam, 1), MAX_BATCH);

    const candidateSelect = 'id, lead_id, user_id, ai_summary, created_at';

    // Only call notes that now carry an AI summary are analysed. Rep-written
    // notes are deliberately ignored — a rep's own account of a call is not a
    // reliable record of what the customer actually said.
    const { data, error } = await supabase
      .from('lead_notes')
      .select(candidateSelect)
      .is('insights_status', null)
      .not('ai_summary', 'is', null)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.error('extract-insights: failed to load candidates', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const notes = (data || []) as CandidateNote[];
    const types = await loadLeadTypes(supabase, notes.map((n) => n.lead_id).filter(Boolean) as string[]);

    let processed = 0;
    let failed = 0;
    let skipped = 0;

    for (const note of notes) {
      const outcome = await processNote(supabase, note, note.lead_id ? types[note.lead_id] ?? null : null);
      if (outcome === 'done') processed++;
      else if (outcome === 'failed') failed++;
      else if (outcome === 'skipped') skipped++;
    }

    return NextResponse.json({
      success: true,
      candidates: notes.length,
      processed,
      failed,
      skipped,
    });
  } catch (error: any) {
    console.error('Error in extract-insights cron:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
