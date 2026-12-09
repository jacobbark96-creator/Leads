import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// Contractors whose phone number has moved to a new profile are deprioritised so
// an inbound call resolves to the active record rather than the stale one.
const DEAD_CONTRACTOR_STATUSES = ['offboarded'];

export async function POST(req: Request) {
  try {
    const bodyText = await req.text();
    const params = new URLSearchParams(bodyText);
    const toRaw = params.get('To') || '';
    const fromRaw = params.get('From') || '';
    
    const host = req.headers.get('host') || 'openlead.co.uk';
    const forwardedProto = req.headers.get('x-forwarded-proto');
    const protocol = forwardedProto || (host.includes('localhost') ? 'http' : 'https');
    const appUrl = `${protocol}://${host}`;

    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || '', process.env.SUPABASE_SERVICE_ROLE_KEY || '');
    let targetUserId = null;
    
    if (toRaw) {
      const numberToMatch = toRaw.replace(/[^\d]/g, '').slice(-10);
      if (numberToMatch.length >= 10) {
        const { data: users } = await supabase.from('users').select('id, twilio_number').not('twilio_number', 'is', null);
        const user = users?.find(u => u.twilio_number && u.twilio_number.replace(/[^\d]/g, '').endsWith(numberToMatch));
        if (user) targetUserId = user.id;
      }
    }

    let callerName = fromRaw;
    // Resolve which record the caller belongs to so the completed call can be
    // logged against it (and its recording summarised). Without this the inbound
    // call is never recorded as a note on the lead/contractor.
    let entityId: string | null = null;
    let entityType: 'lead' | 'contractor' = 'lead';

    if (fromRaw) {
      const cleanFrom = fromRaw.replace(/[^\d]/g, '').slice(-10);
      if (cleanFrom.length >= 7) {
        const fuzzyNum = `%${cleanFrom.split('').join('%')}%`;
        const [{ data: leads }, { data: leadsSecondary }, { data: contractors }] = await Promise.all([
          supabase.from('leads').select('id, name, company').ilike('phone', fuzzyNum).limit(1),
          supabase.from('leads').select('id, name, company').ilike('secondary_phone', fuzzyNum).limit(1),
          supabase
            .from('contractors')
            .select('id, contact_name, company_name, status')
            .or(`phone.ilike.${fuzzyNum},secondary_phone.ilike.${fuzzyNum},other_contact_numbers.ilike.${fuzzyNum}`)
            .limit(10),
        ]);

        const isValidName = (name?: string | null) => name && !name.toLowerCase().includes('unknown');
        const lead = leads?.[0] || leadsSecondary?.[0];

        if (lead && (isValidName(lead.company) || isValidName(lead.name))) {
          callerName = isValidName(lead.company) ? (lead.company as string) : (lead.name as string);
          entityId = lead.id;
          entityType = 'lead';
        } else if (contractors && contractors.length > 0) {
          const contractor =
            contractors.find((c) => !DEAD_CONTRACTOR_STATUSES.includes((c.status || '').toLowerCase())) ||
            contractors[0];
          const name = isValidName(contractor.company_name) ? contractor.company_name : contractor.contact_name;
          if (name) callerName = name;
          entityId = contractor.id;
          entityType = 'contractor';
        }
      }
    }

    // Mirror the outbound flow: once the call is answered, Twilio calls
    // /api/twilio/status with the outcome and the recording so the note is
    // created and the AI summary kicked off. The <Dial> action stays pointed at
    // the fallback handler so missed calls still get the voicemail flow.
    const statusQuery = entityId
      ? `entityId=${encodeURIComponent(entityId)}&amp;userId=${encodeURIComponent(targetUserId || '')}&amp;entityType=${encodeURIComponent(entityType)}`
      : '';
    const callbacks = statusQuery
      ? ` statusCallback="${appUrl}/api/twilio/status?${statusQuery}" statusCallbackEvent="completed" recordingStatusCallback="${appUrl}/api/twilio/status?${statusQuery}" recordingStatusCallbackEvent="completed"`
      : '';

    const twiml = targetUserId 
      ? `<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="25" action="${appUrl}/api/twilio/voice/inbound/fallback"${callbacks} record="record-from-answer"><Client><Identity>${targetUserId}</Identity><Parameter name="callerName" value="${callerName.replace(/[<>&"']/g, '')}" /></Client></Dial></Response>`
      : `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Amy">Hello. Please leave a message after the tone.</Say><Record action="${appUrl}/api/twilio/voice/recording" maxLength="120" playBeep="true" /></Response>`;

    return new NextResponse(twiml, { headers: { 'Content-Type': 'text/xml' } });
  } catch (error) {
    return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response><Say>An error occurred.</Say></Response>`, { headers: { 'Content-Type': 'text/xml' } });
  }
}
