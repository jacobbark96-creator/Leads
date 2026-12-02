import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

/**
 * Inbound email webhook. Handles two distinct jobs:
 *
 *  1. Normal inbound mail (a rep emailing a lead, or vice versa): append the
 *     email as a note on the matching lead. Never creates a lead.
 *
 *  2. Campaign capture: mail BCC'd to a dedicated address (SMARTLEAD_INBOUND_EMAIL)
 *     from an outbound tool like Smartlead. The prospect is created as a lead if
 *     they don't already exist, tagged with its source, and added to the matching
 *     pack so it lands straight in the calling queue.
 */

const CAMPAIGN_INBOUND_EMAIL = (
  process.env.SMARTLEAD_INBOUND_EMAIL || 'smartlead@openlead.co.uk'
).toLowerCase();
const CAMPAIGN_PACK_NAME = process.env.SMARTLEAD_PACK_NAME || 'Smartlead';
const CAMPAIGN_SOURCE = 'smartlead';

// Subjects / senders that signal an automated reply rather than a real prospect.
const AUTO_REPLY_PATTERNS = [
  'out of office', 'out-of-office', 'automatic reply', 'auto-reply', 'autoreply',
  'automatic response', 'automatic notification', 'vacation', 'undeliverable',
  'delivery status', 'mail delivery', 'returned mail', 'delivery failure',
  'failure notice', 'read receipt', 'autosubmitted',
];

function extractEmails(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/([a-zA-Z0-9._+-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/gi);
  return matches ? matches.map(e => e.toLowerCase()) : [];
}

function parseAddressList(raw: string): { name: string; email: string }[] {
  if (!raw) return [];
  const out: { name: string; email: string }[] = [];
  for (const part of raw.split(',')) {
    const match = part.match(/([a-zA-Z0-9._+-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/);
    if (!match) continue;
    const name = part.slice(0, match.index).replace(/["'<>]/g, '').trim();
    out.push({ name, email: match[1].toLowerCase() });
  }
  return out;
}

function looksAutomated(from: string, subject: string): boolean {
  const haystack = `${from} ${subject}`.toLowerCase();
  if (/(mailer-daemon|postmaster|no-?reply|do-?not-?reply)@/.test(haystack)) return true;
  return AUTO_REPLY_PATTERNS.some(p => haystack.includes(p));
}

async function findOrCreateCampaignPack(): Promise<{ id: string; division_id: string | null } | null> {
  const { data: existing } = await supabaseAdmin
    .from('lead_packs')
    .select('id, division_id')
    .ilike('name', CAMPAIGN_PACK_NAME)
    .limit(1);

  if (existing && existing.length > 0) return existing[0];

  const { data: created, error } = await supabaseAdmin
    .from('lead_packs')
    .insert({
      name: CAMPAIGN_PACK_NAME,
      description: 'Leads captured automatically from Smartlead email campaigns',
      color: '#3B82F6',
      icon: 'Layers',
    })
    .select('id, division_id')
    .single();

  if (error) {
    console.error('Failed to create campaign pack:', error);
    return null;
  }
  return created;
}

async function refreshPackStats(packId: string): Promise<void> {
  const { count: total } = await supabaseAdmin
    .from('lead_pack_memberships')
    .select('*', { count: 'exact', head: true })
    .eq('lead_pack_id', packId);

  const { count: called } = await supabaseAdmin
    .from('lead_pack_memberships')
    .select('*', { count: 'exact', head: true })
    .eq('lead_pack_id', packId)
    .eq('status', 'called');

  const t = total ?? 0;
  const c = called ?? 0;

  await supabaseAdmin
    .from('lead_packs')
    .update({ total_leads: t, leads_called: c, leads_remaining: Math.max(0, t - c) })
    .eq('id', packId);
}

async function handleCampaignEmail(ctx: {
  from: string;
  to: string;
  cc: string;
  subject: string;
  text: string;
  crmEmails: Set<string>;
}): Promise<Response> {
  const { from, to, cc, subject, text, crmEmails } = ctx;

  // 1. Never create leads from auto-replies, bounces, or out-of-office messages.
  if (looksAutomated(from, subject)) {
    return NextResponse.json({ success: true, message: 'Automated reply ignored.' });
  }

  // 2. The prospect is the first recipient that is not the campaign inbox or a CRM user.
  const prospect = [...parseAddressList(to), ...parseAddressList(cc)].find(
    a => a.email !== CAMPAIGN_INBOUND_EMAIL && !crmEmails.has(a.email)
  );

  if (!prospect) {
    return NextResponse.json({ success: true, message: 'No prospect address found, ignored.' });
  }

  // 3. Find the lead, or create it from the prospect's address.
  const { data: matches } = await supabaseAdmin
    .from('leads')
    .select('id, name, company, email')
    .eq('email', prospect.email)
    .limit(1);

  const pack = await findOrCreateCampaignPack();
  if (!pack) {
    return NextResponse.json({ error: 'Failed to resolve campaign pack' }, { status: 500 });
  }

  let lead = matches && matches.length > 0 ? matches[0] : null;
  const isNewLead = !lead;

  if (!lead) {
    const displayName =
      prospect.name ||
      prospect.email
        .split('@')[0]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, c => c.toUpperCase());

    const { data: created, error: createError } = await supabaseAdmin
      .from('leads')
      .insert({
        name: displayName.slice(0, 100),
        email: prospect.email,
        phone: 'No Phone',
        status: 'new',
        lead_source: CAMPAIGN_SOURCE,
        upload_name: CAMPAIGN_PACK_NAME,
        is_in_pack: true,
        division_id: pack.division_id ?? null,
      })
      .select('id, name, company, email')
      .single();

    if (createError) {
      console.error('Failed to create lead from campaign email:', createError);
      const { data: retry } = await supabaseAdmin
        .from('leads')
        .select('id, name, company, email')
        .eq('email', prospect.email)
        .limit(1);
      if (!retry || retry.length === 0) {
        return NextResponse.json({ error: 'Failed to create lead' }, { status: 500 });
      }
      lead = retry[0];
    } else {
      lead = created;
    }
  }

  // 4. Add the lead to the campaign pack (idempotent — never duplicates a membership).
  const { error: membershipError } = await supabaseAdmin
    .from('lead_pack_memberships')
    .upsert(
      { lead_pack_id: pack.id, lead_id: lead!.id, status: 'uncalled' },
      { onConflict: 'lead_pack_id,lead_id', ignoreDuplicates: true }
    );
  if (membershipError) console.error('Failed to add lead to campaign pack:', membershipError);

  // 5. Log the campaign email on the lead's timeline.
  let content = `📧 **Email:** ${subject || 'No Subject'}\n**From:** ${from}\n**To:** ${to}\n\n`;
  let cleanText = (text || '').trim();
  if (cleanText.length > 3000) cleanText = cleanText.substring(0, 3000) + '\n...[truncated]';
  content += cleanText || '(no text body)';

  const { error: noteError } = await supabaseAdmin.from('lead_notes').insert({
    lead_id: lead!.id,
    user_id: null,
    author_name: 'Smartlead',
    content,
    internal_only: false,
  });
  if (noteError) console.error('Failed to insert campaign note:', noteError);

  // 6. Keep the pack counters accurate.
  await refreshPackStats(pack.id);

  return NextResponse.json({
    success: true,
    message: isNewLead
      ? 'Lead created and added to campaign pack'
      : 'Campaign email added to existing lead and pack',
  });
}

export async function POST(req: Request) {
  try {
    let from = '';
    let to = '';
    let cc = '';
    let subject = '';
    let text = '';
    let recipientBlob = ''; // provider fields that carry the delivered (BCC) address

    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      const body = await req.json();

      // Resend Format
      if (body.type === 'email.received' && body.data) {
        const rawTo = body.data.to;
        const rawCc = body.data.cc;
        from = body.data.from || '';
        to = Array.isArray(rawTo) ? rawTo.join(', ') : (rawTo || '');
        cc = Array.isArray(rawCc) ? rawCc.join(', ') : (rawCc || '');
        subject = body.data.subject || '';
        text = body.data.text || '';
        recipientBlob = [body.data.recipient, body.data.envelope_to, body.data.delivered_to]
          .filter(Boolean)
          .join(', ');
      }
      // Postmark Format
      else if (body.From && body.To) {
        from = body.From;
        to = body.To;
        cc = body.Cc || '';
        subject = body.Subject || '';
        text = body.TextBody || '';
        recipientBlob = [body.OriginalRecipient, body.MailboxHash].filter(Boolean).join(', ');
      }
      // Generic / Zapier JSON
      else {
        from = body.from || body.sender || '';
        to = body.to || body.recipient || '';
        cc = body.cc || body.bcc || '';
        subject = body.subject || '';
        text = body.text || body.textBody || body.body_plain || body.body || '';
        recipientBlob = [body.recipient, body.delivered_to, body['Delivered-To'], body['X-Original-To']]
          .filter(Boolean)
          .join(', ');
      }
    } else if (contentType.includes('multipart/form-data') || contentType.includes('application/x-www-form-urlencoded')) {
      // Sendgrid / Mailgun Format
      const formData = await req.formData();
      from = (formData.get('from') as string) || (formData.get('sender') as string) || '';
      to = (formData.get('to') as string) || (formData.get('recipient') as string) || '';
      cc = (formData.get('cc') as string) || '';
      subject = (formData.get('subject') as string) || '';
      text = (formData.get('text') as string) || (formData.get('body-plain') as string) || '';
      recipientBlob = (formData.get('recipient') as string) || '';
    }

    if (!from) {
      return NextResponse.json({ error: 'Missing from address' }, { status: 400 });
    }

    // Extract raw email addresses
    const fromEmails = extractEmails(from);
    const toEmails = extractEmails(to);
    const ccEmails = extractEmails(cc);

    if (fromEmails.length === 0) {
      return NextResponse.json({ error: 'Could not parse from email' }, { status: 400 });
    }

    const senderEmail = fromEmails[0];
    const allInvolvedEmails = [...new Set([...fromEmails, ...toEmails, ...ccEmails])];

    // Find the rep/user in the system (the one who sent or received it)
    const { data: involvedUsers } = await supabaseAdmin
      .from('users')
      .select('id, name, email')
      .in('email', allInvolvedEmails);

    const userByEmail = new Map(
      (involvedUsers || []).map(u => [(u.email || '').toLowerCase(), u])
    );
    const crmEmails = new Set(userByEmail.keys());

    // Campaign mail is BCC'd to the dedicated inbox. Detect it across every field
    // a provider might use to report the delivered address.
    const recipientText = [to, cc, recipientBlob].join(', ').toLowerCase();
    const isCampaignEmail = recipientText.includes(CAMPAIGN_INBOUND_EMAIL);

    if (isCampaignEmail) {
      return handleCampaignEmail({ from, to, cc, subject, text, crmEmails });
    }

    // ---- Normal inbound mail: attach to an already-known lead ----
    const { data: leads, error: leadsError } = await supabaseAdmin
      .from('leads')
      .select('id, name, company, email')
      .in('email', allInvolvedEmails);

    if (leadsError) {
      console.error('Error finding leads:', leadsError);
    }

    if (!leads || leads.length === 0) {
      console.log('No matching lead found for emails:', allInvolvedEmails);
      return NextResponse.json({ success: true, message: 'No matching lead found, ignored.' });
    }

    const lead = leads[0];

    // Determine the note author
    let authorName = 'Email Sync';
    let authorId = null;
    const user = userByEmail.get(senderEmail);

    if (user && senderEmail === (user.email || '').toLowerCase()) {
      authorName = user.name;
      authorId = user.id;
    } else if (senderEmail === (lead.email || '').toLowerCase()) {
      authorName = lead.name || lead.company || senderEmail;
    } else {
      authorName = senderEmail;
    }

    let content = `📧 **Email:** ${subject || 'No Subject'}\n**From:** ${from}\n**To:** ${to}\n\n`;

    // Clean up the text body
    let cleanText = text.trim();
    if (cleanText.length > 3000) {
      cleanText = cleanText.substring(0, 3000) + '\n...[truncated]';
    }

    content += cleanText;

    const { error: insertError } = await supabaseAdmin.from('lead_notes').insert({
      lead_id: lead.id,
      user_id: authorId,
      author_name: authorName,
      content: content,
      internal_only: false
    });

    if (insertError) {
      console.error('Error inserting email note:', insertError);
      return NextResponse.json({ error: 'Failed to insert note' }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: 'Email attached to lead successfully' });
  } catch (error: any) {
    console.error('Inbound email webhook error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
