import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getRequestContext } from '@cloudflare/next-on-pages';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const url = new URL(req.url);
    const entityId = url.searchParams.get('entityId');
    let userName = url.searchParams.get('userName') || '';
    const userId = url.searchParams.get('userId');
    const entityType = url.searchParams.get('entityType') || 'lead';

    // The client sends the rep's profile name, but a stale cached profile can
    // deliver the wrong value (e.g. an old "No Name"). Resolve the rep's name
    // from the users table by userId so call notes always show the right person.
    if (userId) {
      try {
        const supabaseAdmin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
        const { data: rep } = await supabaseAdmin
          .from('users')
          .select('name')
          .eq('id', userId)
          .maybeSingle();
        const resolvedName = typeof rep?.name === 'string' ? rep.name.trim() : '';
        if (resolvedName) userName = resolvedName;
      } catch (lookupError) {
        console.error('Rep name lookup error:', lookupError);
      }
    }

    if (!userName) userName = 'A User';

    const bodyText = await req.text();
    const params = new URLSearchParams(bodyText);
    const callStatus = params.get('DialCallStatus') || params.get('CallStatus') || 'unknown';
    const duration = params.get('DialCallDuration') || params.get('CallDuration') || '0';
    const answeredBy = params.get('AnsweredBy');
    const recordingUrl = params.get('RecordingUrl');
    const candidateCallSids = Array.from(new Set([
      params.get('DialCallSid'),
      params.get('CallSid'),
      params.get('ParentCallSid')
    ].filter((value): value is string => Boolean(value))));
    const preferredCallSid = params.get('CallSid') || params.get('ParentCallSid') || params.get('DialCallSid');

    if (recordingUrl && entityId && candidateCallSids.length > 0) {
      const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
      const tableName = entityType === 'contractor' ? 'contractor_notes' : 'lead_notes';
      const idField = entityType === 'contractor' ? 'contractor_id' : 'lead_id';
      const normalizedRecordingUrl = recordingUrl.endsWith('.mp3') ? recordingUrl : `${recordingUrl}.mp3`;
      let updated = false;
      let summariseNoteId: string | null = null;

      for (const callSid of candidateCallSids) {
        const { data: updatedRows, error } = await supabase
          .from(tableName)
          .update({ recording_url: normalizedRecordingUrl })
          .eq('call_sid', callSid)
          .select('id');

        if (error) {
          console.error('Recording Callback Update Error:', error);
          break;
        }

        if (updatedRows && updatedRows.length > 0) {
          updated = true;
          summariseNoteId = updatedRows[0].id;
          break;
        }
      }

      // Twilio recording callbacks use the parent-leg CallSid for <Dial> recordings.
      // If the original note stored a child leg SID, fall back to the most recent
      // answered system call note for this entity that still lacks a recording.
      if (!updated) {
        const { data: fallbackNote, error: fallbackError } = await supabase
          .from(tableName)
          .select('id')
          .eq(idField, entityId)
          .eq('author_name', 'System')
          .like('content', '📞 Call by %: Answered (%)')
          .is('recording_url', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (fallbackError) {
          console.error('Recording Callback Fallback Lookup Error:', fallbackError);
        } else if (fallbackNote?.id) {
          const { error: fallbackUpdateError } = await supabase
            .from(tableName)
            .update({ recording_url: normalizedRecordingUrl, call_sid: preferredCallSid || candidateCallSids[0] || null })
            .eq('id', fallbackNote.id);

          if (fallbackUpdateError) {
            console.error('Recording Callback Fallback Update Error:', fallbackUpdateError);
          } else {
            summariseNoteId = fallbackNote.id;
          }
        }
      }

      // The <Dial> action callback delivers the call outcome AND the recording in
      // a single request. If no note exists yet for this call we must create one
      // here, otherwise the answered call is never logged and its recording is
      // never summarised. Twilio only records from the point of answer
      // (record-from-answer), so a recording always means the call was answered.
      if (!summariseNoteId) {
        const { data: createdNote, error: createError } = await supabase
          .from(tableName)
          .insert([{
            [idField]: entityId,
            content: `📞 Call by ${userName}: Answered (${duration} seconds)`,
            author_name: 'System',
            user_id: userId,
            call_sid: preferredCallSid || candidateCallSids[0] || null,
            recording_url: normalizedRecordingUrl
          }])
          .select('id')
          .maybeSingle();

        if (createError) {
          console.error('Recording Callback Note Insert Error:', createError);
        } else if (createdNote?.id) {
          summariseNoteId = createdNote.id;
        }
      }

      // Kick off AI summarisation in the background (best effort). On Cloudflare a
      // floating promise is cancelled as soon as the response is returned, so the
      // request has to be registered with waitUntil to actually run.
      if (summariseNoteId) {
        const requestOrigin = new URL(req.url).origin;
        const origin = requestOrigin && !requestOrigin.includes('localhost')
          ? requestOrigin
          : (process.env.NEXT_PUBLIC_APP_URL || 'https://openlead.co.uk');
        const table = entityType === 'contractor' ? 'contractor' : 'lead';
        const summaryRequest = fetch(`${origin}/api/cron/summarize-calls?noteId=${summariseNoteId}&table=${table}`, {
          headers: { authorization: `Bearer ${process.env.CRON_SECRET || ''}` },
        }).catch(() => {});

        try {
          getRequestContext().ctx.waitUntil(summaryRequest);
        } catch {
          // Not running on Cloudflare (e.g. local dev) — the fetch has started anyway.
        }
      }

      return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`, {
        headers: { 'Content-Type': 'text/xml' }
      });
    }

    if (['initiated', 'ringing'].includes(callStatus)) {
      return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`, { 
        headers: { 'Content-Type': 'text/xml' } 
      });
    }

    if (entityId && entityId.trim() !== '') {
      const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
      let statusText = callStatus;
      if (callStatus === 'completed') statusText = 'Answered';
      if (callStatus === 'no-answer') statusText = 'Voicemail';
      if (callStatus === 'busy') statusText = 'Busy';
      if (callStatus === 'failed') {
        // If the call dropped (e.g. AI closed the WebSocket) but had a duration, it was actually answered
        if (parseInt(duration || '0', 10) > 0 || answeredBy) {
          statusText = 'Answered';
        } else {
          statusText = 'Failed';
        }
      }
      if (callStatus === 'canceled') statusText = 'Canceled';

      // We only insert a note here if it's NOT Voicemail handled by AMD, 
      // but if it's 'completed' and short, AMD might have already inserted a note. 
      // We'll let this insert anyway, it will just say "Answered (X seconds)".
      const noteContent = `📞 Call by ${userName}: ${statusText} (${duration} seconds)`;
      const tableName = entityType === 'contractor' ? 'contractor_notes' : 'lead_notes';
      const idField = entityType === 'contractor' ? 'contractor_id' : 'lead_id';
      const callSid = preferredCallSid || null;

      // Twilio can deliver both the <Dial> action callback and the parent-leg
      // status callback for the same call; only log the first one.
      let alreadyLogged = false;
      if (callSid) {
        const { data: existingNote } = await supabase
          .from(tableName)
          .select('id')
          .eq('call_sid', callSid)
          .limit(1)
          .maybeSingle();
        alreadyLogged = Boolean(existingNote?.id);
      }

      if (!alreadyLogged) {
        await supabase.from(tableName).insert([{
          [idField]: entityId,
          content: noteContent,
          author_name: 'System',
          user_id: userId,
          call_sid: callSid
        }]);
      }

      // Disposition in lead_pack_memberships if it was a failed connection (Voicemail, Not viable, Busy, Failed)
      // Answered calls are left without a pack disposition (set manually by reps).
      if (entityType === 'lead' && ['Voicemail', 'Not viable', 'Busy', 'Failed', 'Canceled'].includes(statusText)) {
        const { data: membership } = await supabase
          .from('lead_pack_memberships')
          .select('id')
          .eq('lead_id', entityId)
          .is('disposition', null)
          .limit(1)
          .maybeSingle();

        if (membership?.id) {
          await supabase.rpc('complete_lead_in_pack', {
            p_membership_id: membership.id,
            p_disposition: statusText,
            p_notes: '' 
          });
        }
      }
    }

    return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`, { 
      headers: { 'Content-Type': 'text/xml' } 
    });
  } catch (error: any) {
    console.error('Status Callback Error:', error);
    return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`, { 
      headers: { 'Content-Type': 'text/xml' } 
    });
  }
}
