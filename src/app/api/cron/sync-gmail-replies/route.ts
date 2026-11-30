import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

async function getAccessToken(refreshToken: string) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to refresh token');
  return data.access_token;
}

function extractEmails(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g);
  return matches ? matches.map((e) => e.toLowerCase()) : [];
}

export async function GET(req: Request) {
  // Simple auth check via secret header
  const authHeader = req.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    // 1. Fetch users with Google connection
    const { data: users, error: usersError } = await supabaseAdmin
      .from('users')
      .select('id, google_refresh_token, name')
      .not('google_refresh_token', 'is', null);

    if (usersError) throw usersError;

    let totalSynced = 0;

    for (const user of users) {
      if (!user.google_refresh_token) continue;

      try {
        const accessToken = await getAccessToken(user.google_refresh_token);
        
        // 2. Fetch recent messages (replies) from INBOX
        // q=label:INBOX newer_than:2d (last 48 hours to be safe)
        const listRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=label:INBOX newer_than:2d&maxResults=50`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        
        if (!listRes.ok) {
            console.error(`Failed to list messages for user ${user.id}`);
            continue;
        }

        const { messages = [] } = await listRes.json();

        for (const msg of messages) {
          // Check if already synced
          const { data: existing } = await supabaseAdmin
            .from('lead_notes')
            .select('id')
            .eq('gmail_message_id', msg.id)
            .maybeSingle();

          if (existing) continue;

          // 3. Get message details
          const detailRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          
          if (!detailRes.ok) continue;
          
          const detail = await detailRes.json();
          
          const headers = detail.payload?.headers || [];
          const fromHeader = headers.find((h: any) => h.name === 'From')?.value || '';
          const subject = headers.find((h: any) => h.name === 'Subject')?.value || 'No Subject';
          
          // Extract email from "Name <email@example.com>"
          const emailMatch = fromHeader.match(/<(.+)>|([^<\s]+@[^>\s]+)/);
          const senderEmail = emailMatch ? (emailMatch[1] || emailMatch[2]) : fromHeader;

          if (!senderEmail) continue;

          const cleanSenderEmail = senderEmail.toLowerCase().replace(/[<>]/g, '').trim();

          // 4. Match with Lead
          const { data: lead } = await supabaseAdmin
            .from('leads')
            .select('id, name, company')
            .eq('email', cleanSenderEmail)
            .maybeSingle();

          if (lead) {
            // 5. Insert note
            const { error: insertError } = await supabaseAdmin.from('lead_notes').insert({
              lead_id: lead.id,
              user_id: user.id,
              author_name: 'Gmail Sync',
              content: `📥 Received Email: ${subject}\n\nPreview: ${detail.snippet}`,
              gmail_message_id: msg.id,
              internal_only: false,
              attachments: [],
              mentions: []
            });

            if (!insertError) {
                totalSynced++;
                
                // 6. Create notification for the rep
                await supabaseAdmin.from('notifications').insert({
                  user_id: user.id,
                  title: 'New Email Reply',
                  content: `Received email from ${lead.name || lead.company || cleanSenderEmail}: ${subject}`,
                  type: 'system',
                  metadata: {
                    type: 'gmail_reply',
                    lead_id: lead.id,
                    message_id: msg.id,
                    sender: cleanSenderEmail
                  }
                });
            } else {
                console.error('Error inserting synced note:', insertError);
            }
          }
        }

        // 7. Scan the SENT box (OAuth) for outgoing emails and log them against matching leads
        const sentListRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=label:SENT newer_than:2d&maxResults=50`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        if (!sentListRes.ok) {
          console.error(`Failed to list sent messages for user ${user.id}`);
        } else {
          const { messages: sentMessages = [] } = await sentListRes.json();

          for (const msg of sentMessages) {
            // Check if already synced
            const { data: existingSent } = await supabaseAdmin
              .from('lead_notes')
              .select('id')
              .eq('gmail_message_id', msg.id)
              .maybeSingle();

            if (existingSent) continue;

            // Fetch recipient headers
            const sentDetailRes = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=metadata&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Bcc&metadataHeaders=Subject`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );

            if (!sentDetailRes.ok) continue;

            const sentDetail = await sentDetailRes.json();
            const sentHeaders = sentDetail.payload?.headers || [];
            const headerValue = (name: string) =>
              sentHeaders.find((h: any) => h.name === name)?.value || '';

            const subject = headerValue('Subject') || 'No Subject';
            const recipients = [
              ...new Set([
                ...extractEmails(headerValue('To')),
                ...extractEmails(headerValue('Cc')),
                ...extractEmails(headerValue('Bcc')),
              ]),
            ];

            if (recipients.length === 0) continue;

            // Match any recipient against a lead
            const { data: sentLeads } = await supabaseAdmin
              .from('leads')
              .select('id, name, company')
              .in('email', recipients)
              .limit(1);

            const sentLead = sentLeads?.[0];
            if (!sentLead) continue;

            const { error: sentInsertError } = await supabaseAdmin.from('lead_notes').insert({
              lead_id: sentLead.id,
              user_id: user.id,
              author_name: user.name || 'Email Sync',
              content: `✉️ Sent Email: ${subject}\n\nPreview: ${sentDetail.snippet || ''}`,
              gmail_message_id: msg.id,
              internal_only: false,
              attachments: [],
              mentions: []
            });

            if (!sentInsertError) {
              totalSynced++;
            } else {
              console.error('Error inserting sent email note:', sentInsertError);
            }
          }
        }
      } catch (userError) {
        console.error(`Failed to sync Gmail for user ${user.id}:`, userError);
      }
    }

    return NextResponse.json({ success: true, synced_count: totalSynced });
  } catch (error: any) {
    console.error('Gmail sync cron error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
