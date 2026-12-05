import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// Open Energy Residential division — the auto_assign_lead_division trigger also
// enforces this from building_type, but we set it explicitly for clarity.
const RESIDENTIAL_DIVISION_ID = 'c59d862c-8379-47f8-a6ed-adb64104a9b9';

// ---------------------------------------------------------------------------
// Svix signature verification (Resend signs webhooks with Svix).
// ---------------------------------------------------------------------------
function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function verifySvix(
  secret: string,
  id: string,
  timestamp: string,
  signature: string,
  payload: string
): Promise<boolean> {
  const key = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    base64ToBytes(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signedContent = `${id}.${timestamp}.${payload}`;
  const sigBytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(signedContent))
  );
  let binary = '';
  sigBytes.forEach((b) => { binary += String.fromCharCode(b); });
  const expected = btoa(binary);

  // Header format: "v1,<sig> v1,<sig2>"
  return signature.split(' ').some((part) => {
    const sig = part.includes(',') ? part.split(',')[1] : part;
    return sig === expected;
  });
}

// ---------------------------------------------------------------------------
// Tolerant parsing of a forwarded form-submission email.
// ---------------------------------------------------------------------------
function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n');
}

function fieldValue(text: string, labels: string[]): string | null {
  for (const label of labels) {
    const re = new RegExp(`(?:^|\\n)\\s*${label}\\s*[:\\-]\\s*(.+)`, 'i');
    const m = text.match(re);
    if (m && m[1]) {
      const v = m[1].split('\n')[0].replace(/[<>]/g, '').trim();
      if (v) return v;
    }
  }
  return null;
}

function extractEmail(text: string): string | null {
  const EMAIL_RE = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/;
  const labelled = fieldValue(text, ['email address', 'e-mail', 'email']);
  if (labelled) {
    const m = labelled.match(EMAIL_RE);
    if (m) return m[0];
  }
  const all = text.match(new RegExp(EMAIL_RE, 'g')) || [];
  const own = all.filter((e) => !/openlead\.co\.uk|resend\.(dev|com)/i.test(e));
  return own[0] || null;
}

function extractPhone(text: string): string | null {
  const labelled = fieldValue(text, ['phone number', 'contact number', 'telephone', 'mobile', 'tel', 'phone']);
  const candidates = [labelled, text].filter(Boolean) as string[];
  for (const c of candidates) {
    // UK mobile (07… / +447…) first, then any general UK number.
    const m =
      c.match(/(?:\+44\s?|\b0)7\d{3}[\s\-]?\d{3}[\s\-]?\d{3}\b/) ||
      c.match(/(?:\+44\s?\d[\d\s\-]{7,12}\d)|\b0\d{2,4}[\s\-]?\d{3,4}[\s\-]?\d{3,4}\b/);
    if (m) return m[0].trim();
  }
  return null;
}

export async function POST(req: Request) {
  try {
    const payload = await req.text();

    // Verify the webhook signature when a secret is configured.
    const secret = process.env.RESEND_WEBHOOK_SECRET;
    if (secret) {
      const id = req.headers.get('svix-id') || '';
      const timestamp = req.headers.get('svix-timestamp') || '';
      const signature = req.headers.get('svix-signature') || '';
      if (!id || !timestamp || !signature) {
        return NextResponse.json({ error: 'Missing signature headers' }, { status: 400 });
      }
      const fresh = Math.abs(Date.now() / 1000 - Number(timestamp)) < 300;
      if (!fresh || !(await verifySvix(secret, id, timestamp, signature, payload))) {
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
      }
    }

    const event = JSON.parse(payload);
    if (event?.type !== 'email.received') {
      return NextResponse.json({ skipped: 'ignored-event' });
    }

    const emailId: string | undefined = event?.data?.email_id;
    const subject: string = event?.data?.subject || '(no subject)';
    const forwardedFrom: string = event?.data?.from || '';
    if (!emailId) return NextResponse.json({ error: 'Missing email_id' }, { status: 400 });

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // Idempotency: a webhook retry must not create a second lead.
    const { data: existing } = await supabase
      .from('leads')
      .select('id')
      .eq('source_email_id', emailId)
      .maybeSingle();
    if (existing) return NextResponse.json({ skipped: 'duplicate', leadId: existing.id });

    // Fetch the full email content (webhooks carry metadata only).
    const contentRes = await fetch(`https://api.resend.com/emails/receiving/${emailId}`, {
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
    });
    const email = await contentRes.json().catch(() => ({}));
    const bodyText: string = (email?.text || stripHtml(email?.html || '') || '').slice(0, 5000);

    const phone = extractPhone(bodyText);
    const leadEmail = extractEmail(bodyText);
    const labelledName = fieldValue(bodyText, ['full name', 'name']);
    const name =
      labelledName ||
      (leadEmail ? leadEmail.split('@')[0].replace(/[._\-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '') ||
      'Residential Enquiry';

    const { data: lead, error } = await supabase
      .from('leads')
      .insert({
        name,
        phone: phone || '',
        email: leadEmail || null,
        status: 'fresh',
        lead_type: 'residential',
        building_type: 'Residential',
        lead_source: 'Form Email',
        division_id: RESIDENTIAL_DIVISION_ID,
        source_email_id: emailId,
      })
      .select('id')
      .single();

    if (error) {
      // Unique violation => a concurrent retry already created the lead.
      if ((error as any).code === '23505') {
        return NextResponse.json({ skipped: 'duplicate' });
      }
      console.error('Inbound email lead insert failed:', error);
      return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }

    // Record the original email on the lead so reps can see the form submission.
    await supabase.from('lead_notes').insert([{
      lead_id: lead.id,
      user_id: null,
      author_name: 'Form Email',
      content: `📧 Inbound form email: ${subject}\n\nFrom: ${forwardedFrom}\n\n${bodyText}`.trim(),
    }]);

    return NextResponse.json({ success: true, leadId: lead.id });
  } catch (error: any) {
    console.error('Inbound email webhook error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
