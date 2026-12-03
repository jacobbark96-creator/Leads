import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import {
  addLeadToCampaignPack,
  CAMPAIGN_PACK_NAME,
  CAMPAIGN_SOURCE,
} from '@/lib/campaignPack';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

/**
 * Smartlead webhook receiver.
 *
 * Smartlead POSTs a flat JSON event whenever something happens in a campaign
 * (payload always carries an `event_type`). We use it to pull outreach into the
 * CRM automatically:
 *
 *  - EMAIL_SENT       : each campaign email (first + follow-ups) is logged on
 *                       the lead timeline in the same shape a rep's sent email
 *                       uses, so the outreach thread is viewable. The first one
 *                       also creates the lead (if missing) and adds it to the
 *                       "Smartlead" pack.
 *  - EMAIL_REPLY      : the reply is logged as a note on the lead.
 *
 * Register it once with:
 *   POST https://server.smartlead.ai/api/v1/webhook/create?api_key=KEY
 *   {
 *     "name": "OpenLead CRM",
 *     "webhook_url": "https://openlead.co.uk/api/webhooks/smartlead?secret=YOUR_SECRET",
 *     "association_type": "user",
 *     "event_type_map": { "EMAIL_SENT": true, "EMAIL_REPLY": true }
 *   }
 *
 * If SMARTLEAD_WEBHOOK_SECRET is set, requests must include it as `?secret=` or
 * the `x-smartlead-secret` header.
 *
 * If SMARTLEAD_API_KEY is set, the lead's business (company) name is resolved
 * from Smartlead by email, since the webhook payload itself never carries one.
 */

const WEBHOOK_SECRET = process.env.SMARTLEAD_WEBHOOK_SECRET || '';
const SMARTLEAD_API_KEY = process.env.SMARTLEAD_API_KEY || '';

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function titleCaseLocalPart(email: string): string {
  return email
    .split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

// Smartlead's send/reply webhooks are flat and carry no company name, so fall
// back to a lookup by email. The lead record in Smartlead keeps first/last name
// and company_name separately from the campaign events.
async function fetchCompanyFromSmartlead(email: string): Promise<string> {
  if (!SMARTLEAD_API_KEY) return '';
  try {
    const res = await fetch(
      `https://server.smartlead.ai/api/v1/leads/?api_key=${encodeURIComponent(
        SMARTLEAD_API_KEY
      )}&email=${encodeURIComponent(email)}`
    );
    if (!res.ok) return '';
    const data: any = await res.json();
    return firstString(data && data.company_name);
  } catch (error) {
    console.error('Smartlead company lookup failed:', error);
    return '';
  }
}

export async function POST(req: Request) {
  try {
    if (WEBHOOK_SECRET) {
      const url = new URL(req.url);
      const provided =
        url.searchParams.get('secret') || req.headers.get('x-smartlead-secret') || '';
      if (provided !== WEBHOOK_SECRET) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
    }

    const body: any = await req.json();

    const eventType = firstString(body.event_type, body.event, body.type).toUpperCase();
    const leadPayload = body.lead || body.lead_data || body.lead_details || {};

    const email = firstString(
      leadPayload.email,
      leadPayload.to_email,
      body.to_email,
      body.email,
      body.lead_email
    ).toLowerCase();

    if (!email || !email.includes('@')) {
      return NextResponse.json({ success: true, message: 'No lead email in payload, ignored.' });
    }

    const firstName = firstString(leadPayload.first_name, leadPayload.firstName);
    const lastName = firstString(leadPayload.last_name, leadPayload.lastName);
    let company = firstString(
      leadPayload.company_name,
      leadPayload.company,
      leadPayload.organization,
      body.company_name
    );

    // Already in the CRM?
    const { data: existing } = await supabaseAdmin
      .from('leads')
      .select('id, name, company, email')
      .eq('email', email)
      .limit(1);

    let lead = existing && existing.length > 0 ? existing[0] : null;

    // A new outreach start (first email) or a reply from someone we don't have yet.
    const isLeadCreationEvent =
      eventType === 'FIRST_EMAIL_SENT' ||
      (eventType === 'EMAIL_SENT' && Number(body.sequence_number) === 1);

    // Payloads never carry a company name, so resolve it from Smartlead for the
    // events that create or enrich a lead.
    if (!company && (isLeadCreationEvent || eventType === 'EMAIL_REPLY')) {
      company = await fetchCompanyFromSmartlead(email);
    }

    if (!lead && (isLeadCreationEvent || eventType === 'EMAIL_REPLY')) {
      const displayName =
        [firstName, lastName].filter(Boolean).join(' ').trim() ||
        firstString(body.to_name) ||
        titleCaseLocalPart(email);

      const { data: created, error: createError } = await supabaseAdmin
        .from('leads')
        .insert({
          name: displayName.slice(0, 100),
          company: company ? company.slice(0, 200) : null,
          email,
          phone: 'No Phone',
          status: 'new',
          lead_source: CAMPAIGN_SOURCE,
          upload_name: CAMPAIGN_PACK_NAME,
          is_in_pack: true,
        })
        .select('id, name, company, email')
        .single();

      if (createError) {
        console.error('Failed to create lead from Smartlead webhook:', createError);
        const { data: retry } = await supabaseAdmin
          .from('leads')
          .select('id, name, company, email')
          .eq('email', email)
          .limit(1);
        lead = retry && retry.length > 0 ? retry[0] : null;
      } else {
        lead = created;
      }
    }

    if (!lead) {
      return NextResponse.json({ success: true, message: `No lead for ${eventType}, ignored.` });
    }

    // Backfill the business name on a lead that predates the company lookup.
    if (company && !lead.company) {
      await supabaseAdmin
        .from('leads')
        .update({ company: company.slice(0, 200) })
        .eq('id', lead.id);
      lead = { ...lead, company };
    }

    // New outreach -> make sure the lead is in the Smartlead pack.
    if (isLeadCreationEvent) {
      const pack = await addLeadToCampaignPack(lead.id);
      if (pack?.division_id) {
        await supabaseAdmin
          .from('leads')
          .update({ division_id: pack.division_id })
          .eq('id', lead.id)
          .is('division_id', null);
      }
    }

    // Log the event on the lead's timeline.
    let content: string | null = null;
    let messageId: string | null = null;

    if (eventType === 'EMAIL_REPLY') {
      const reply = body.reply || body.reply_message || {};
      const replySubject = firstString(
        reply.subject,
        body.subject,
        body.reply_subject,
        body.custom_subject
      );
      const replyBody = firstString(
        reply.body,
        reply.text,
        body.reply_body,
        body.preview_text
      );
      content =
        `📧 **Smartlead reply**${replySubject ? `: ${replySubject}` : ''}\n\n` +
        (replyBody || '(no body)').slice(0, 3000);
      messageId = firstString(reply.message_id);
    } else if (eventType === 'EMAIL_SENT' || eventType === 'FIRST_EMAIL_SENT') {
      // Store each campaign email in the same shape a rep's sent email uses, so
      // the outreach thread is viewable from the lead timeline.
      const subject = firstString(body.custom_subject, body.subject, body.email_subject);
      const emailBody = firstString(
        body.custom_email_message,
        body.email_body,
        body.html_body,
        body.message_body,
        body.body,
        body.message,
        body.preview_text
      );
      content = `✉️ Sent Email: ${subject || '(no subject)'}\n\n---\n\n${emailBody || '(no body)'}`;
      messageId = firstString(body.message_id, body.email_stats_id, body.stats_id);
    }

    if (content) {
      // Smartlead retries the webhook on delivery failure, so skip a note we have
      // already stored for this message.
      if (messageId) {
        const { data: dupe } = await supabaseAdmin
          .from('lead_notes')
          .select('id')
          .eq('gmail_message_id', messageId)
          .maybeSingle();
        if (dupe) {
          return NextResponse.json({
            success: true,
            event: eventType,
            leadId: lead.id,
            duplicate: true,
          });
        }
      }

      const { error: noteError } = await supabaseAdmin.from('lead_notes').insert({
        lead_id: lead.id,
        user_id: null,
        author_name: 'Smartlead',
        content,
        gmail_message_id: messageId,
        internal_only: false,
      });
      if (noteError) console.error('Failed to insert Smartlead note:', noteError);
    }

    return NextResponse.json({ success: true, event: eventType, leadId: lead.id });
  } catch (error: any) {
    console.error('Smartlead webhook error:', error);
    return NextResponse.json({ error: error?.message || 'Webhook error' }, { status: 500 });
  }
}
