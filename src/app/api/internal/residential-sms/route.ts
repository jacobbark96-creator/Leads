import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { TwilioProvider } from '@/lib/communication/twilio';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// Normalise a UK-style number into E.164 (mirrors the logic in /api/twilio/send-sms).
function normalizeNumber(num: string): string {
  if (!num) return '';
  let cleaned = num.replace(/[^\d+a-z:]/g, '');
  if (!cleaned.includes('+')) {
    const isWhatsapp = cleaned.startsWith('whatsapp:');
    const numPart = isWhatsapp ? cleaned.replace('whatsapp:', '') : cleaned;
    if (numPart.startsWith('0')) {
      const withCode = '+44' + numPart.substring(1);
      cleaned = isWhatsapp ? `whatsapp:${withCode}` : withCode;
    } else if (!numPart.startsWith('44')) {
      const withCode = '+' + numPart;
      cleaned = isWhatsapp ? `whatsapp:${withCode}` : withCode;
    } else {
      const withCode = '+' + numPart;
      cleaned = isWhatsapp ? `whatsapp:${withCode}` : withCode;
    }
  }
  return cleaned;
}

// Very small merge-field renderer. Unknown tokens are left untouched.
function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{(\w+)\}/g, (match, key) => {
    const value = vars[key.toLowerCase()];
    return value === undefined ? match : value;
  });
}

export async function POST(req: Request) {
  try {
    const expected = process.env.INTERNAL_API_SECRET || process.env.CRON_SECRET || '';
    if (expected) {
      const provided = req.headers.get('x-internal-secret') || '';
      if (provided !== expected) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
    }

    const { leadId } = await req.json().catch(() => ({ leadId: null }));
    if (!leadId) return NextResponse.json({ error: 'Missing leadId' }, { status: 400 });

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: lead } = await supabase
      .from('leads')
      .select('id, name, company, phone, building_type, residential_sms_sent_at')
      .eq('id', leadId)
      .maybeSingle();

    if (!lead) return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
    if (lead.building_type !== 'Residential') return NextResponse.json({ skipped: 'not-residential' });
    if (!lead.phone) return NextResponse.json({ skipped: 'no-phone' });
    if (lead.residential_sms_sent_at) return NextResponse.json({ skipped: 'already-sent' });

    // Load config
    const { data: settings } = await supabase
      .from('system_settings')
      .select('key, value')
      .in('key', ['residential_autotext_enabled', 'residential_sms_template_id', 'company_sms_number']);
    const settingMap: Record<string, string> = {};
    (settings || []).forEach((s: any) => { settingMap[s.key] = s.value; });

    if (settingMap['residential_autotext_enabled'] !== 'true') {
      return NextResponse.json({ skipped: 'disabled' });
    }

    const companyNumber = normalizeNumber(settingMap['company_sms_number'] || '');
    if (!companyNumber || companyNumber.startsWith('whatsapp:')) {
      return NextResponse.json({ skipped: 'no-company-number' });
    }

    // Pick the template: explicit id, else the first active residential_welcome template.
    let template: any = null;
    if (settingMap['residential_sms_template_id']) {
      const { data } = await supabase
        .from('sms_templates')
        .select('*')
        .eq('id', settingMap['residential_sms_template_id'])
        .maybeSingle();
      template = data;
    }
    if (!template) {
      const { data } = await supabase
        .from('sms_templates')
        .select('*')
        .eq('type', 'residential_welcome')
        .eq('is_active', true)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      template = data;
    }
    if (!template || !template.body) return NextResponse.json({ skipped: 'no-template' });

    const firstName = (lead.name || '').trim().split(/\s+/)[0] || 'there';
    const body = renderTemplate(template.body, {
      first_name: firstName,
      name: lead.name || '',
      company: lead.company || '',
    });

    // Claim the lead first so a duplicate trigger fire can't double-send.
    const { data: claimed } = await supabase
      .from('leads')
      .update({ residential_sms_sent_at: new Date().toISOString() })
      .eq('id', lead.id)
      .is('residential_sms_sent_at', null)
      .select('id')
      .maybeSingle();
    if (!claimed) return NextResponse.json({ skipped: 'already-sent' });

    const to = normalizeNumber(lead.phone);
    const provider = new TwilioProvider();
    const host = req.headers.get('host') || 'openlead.co.uk';
    const protocol = req.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https');
    const result = await provider.sendSMS({
      to,
      from: companyNumber,
      body,
      statusCallback: `${protocol}://${host}/api/twilio/sms-status`,
    });

    // Log outbound message
    await supabase.from('sms_messages').insert([{
      user_id: null,
      lead_id: lead.id,
      contact_number: to,
      direction: 'outbound',
      body,
      is_read: false,
      twilio_sid: result.sid || null,
      delivery_status: result.success ? (result.status || 'sent') : 'failed',
    }]);

    // Log in the lead's interaction notes
    await supabase.from('lead_notes').insert([{
      lead_id: lead.id,
      user_id: null,
      author_name: 'Open Energy Services',
      content: `✉️ Sent SMS: ${body}`,
    }]);

    if (!result.success) {
      console.error('Residential SMS send failed:', result.error);
      return NextResponse.json({ error: result.error }, { status: 502 });
    }

    return NextResponse.json({ success: true, sid: result.sid });
  } catch (error: any) {
    console.error('Residential SMS error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
