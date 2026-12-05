import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const twilioSid = process.env.TWILIO_ACCOUNT_SID;
    const twilioToken = process.env.TWILIO_AUTH_TOKEN;

    if (!twilioSid || !twilioToken) {
      return NextResponse.json({ error: 'Twilio credentials not configured' }, { status: 500 });
    }

    const authHeader = 'Basic ' + btoa(`${twilioSid}:${twilioToken}`);
    const supabaseAdmin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

    // Resolve the requesting user (optional). Used to gate super admin call recordings.
    let requesterEmail = '';
    let requesterId = '';
    const requestAuthHeader = request.headers.get('authorization');
    if (requestAuthHeader?.toLowerCase().startsWith('bearer ')) {
      const token = requestAuthHeader.slice(7);
      const { data: { user: authUser } } = await supabaseAdmin.auth.getUser(token);
      if (authUser) {
        requesterId = authUser.id;
        const { data: requesterProfile } = await supabaseAdmin
          .from('users')
          .select('email')
          .eq('id', authUser.id)
          .single();
        requesterEmail = (requesterProfile?.email || '').toLowerCase();
      }
    }
    // Only Jake (or the super admin themselves) may listen to a super admin's call recordings.
    const isJake = requesterEmail === 'jake@openlead.co.uk';

    const { data: users, error: usersError } = await supabaseAdmin
      .from('users')
      .select('id, name, twilio_number, role')
      .not('twilio_number', 'is', null)
      .neq('twilio_number', '');

    if (usersError) return NextResponse.json({ error: 'Database error' }, { status: 500 });

    const url = new URL(request.url);
    const dateRange = url.searchParams.get('dateRange') || 'total';

    let startTimeFilter = '';
    const now = new Date();
    if (dateRange === 'today') {
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      startTimeFilter = `&StartTime>=${today.toISOString().split('T')[0]}`;
    } else if (dateRange === 'week') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      startTimeFilter = `&StartTime>=${weekAgo.toISOString().split('T')[0]}`;
    } else if (dateRange === 'month') {
      const twentyNineDaysAgo = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
      startTimeFilter = `&StartTime>=${twentyNineDaysAgo.toISOString().split('T')[0]}`;
    } else if (dateRange === 'total') {
      const twentyNineDaysAgo = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
      startTimeFilter = `&StartTime>=${twentyNineDaysAgo.toISOString().split('T')[0]}`;
    }

    const callsUrl = `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Calls.json?PageSize=1000${startTimeFilter}`;
    const recordingsUrl = `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Recordings.json?PageSize=1000${startTimeFilter.replace('StartTime', 'DateCreated')}`;
    const balanceUrl = `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Balance.json`;

    const fetchAllTwilioPages = async (initialUrl: string, dataKey: string) => {
      let results: any[] = [];
      let nextUrl: string | null = initialUrl;
      let pageCount = 0;
      while (nextUrl && pageCount < 5) { // Fetch up to 5,000 records
        const response = await fetch(nextUrl, { headers: { 'Authorization': authHeader } });
        if (!response.ok) {
          if (pageCount === 0) throw new Error(`Failed to fetch ${dataKey}`);
          break;
        }
        const data = await response.json();
        results = results.concat(data[dataKey] || []);
        nextUrl = data.next_page_uri ? `https://api.twilio.com${data.next_page_uri}` : null;
        pageCount++;
      }
      return results;
    };

    const [calls, recordings, balanceResponse] = await Promise.all([
      fetchAllTwilioPages(callsUrl, 'calls').catch(e => { console.error(e); return []; }),
      fetchAllTwilioPages(recordingsUrl, 'recordings').catch(e => { console.error(e); return []; }),
      fetch(balanceUrl, { headers: { 'Authorization': authHeader } })
    ]);

    let balance = '0.00';
    let currency = 'USD';
    if (balanceResponse.ok) {
      const balanceData = await balanceResponse.json();
      balance = balanceData.balance || '0.00';
      currency = balanceData.currency || 'USD';
    }

    const recordingMap = new Map();
    recordings.forEach((r: any) => {
      const cleanUrl = `https://api.twilio.com${r.uri.replace('.json', '.mp3')}`;
      const proxyUrl = `/api/twilio/media?url=${encodeURIComponent(cleanUrl)}`;
      recordingMap.set(r.call_sid, proxyUrl);
    });

    const repSummaries = (users || []).map(user => ({
      id: user.id,
      name: user.name || 'Unknown User',
      twilioNumber: user.twilio_number,
      role: user.role,
      totalCalls: 0,
      totalDuration: 0,
      logs: [] as any[]
    }));

    let totalGlobalCalls = 0;
    let totalGlobalDuration = 0;
    const activeUserIds = new Set();

    const normalizeNumber = (num: string) => {
      if (!num) return '';
      let cleaned = num.replace(/[^\d+]/g, '');
      if (cleaned.startsWith('0') && !cleaned.startsWith('+')) {
        cleaned = '+44' + cleaned.substring(1);
      }
      if (cleaned && !cleaned.startsWith('+')) {
        cleaned = '+' + cleaned;
      }
      return cleaned;
    };

    const uniqueTargetNumbers = new Set<string>();

    calls.forEach((call: any) => {
      const rep = repSummaries.find(r => 
        normalizeNumber(r.twilioNumber) === normalizeNumber(call.from) || 
        normalizeNumber(r.twilioNumber) === normalizeNumber(call.to)
      );
      if (rep) {
        totalGlobalCalls++;
        activeUserIds.add(rep.id);

        const duration = parseInt(call.duration || '0', 10);
        rep.totalCalls++;
        rep.totalDuration += duration;
        totalGlobalDuration += duration;

        const isOutbound = normalizeNumber(call.from) === normalizeNumber(rep.twilioNumber);
        const targetNumber = isOutbound ? call.to : call.from;
        if (targetNumber) {
          uniqueTargetNumbers.add(targetNumber);
        }

        rep.logs.push({
          id: call.sid,
          direction: isOutbound ? 'outbound' : 'inbound',
          to: targetNumber,
          duration: duration,
          status: call.status,
          time: call.start_time,
          recordingUrl: recordingMap.get(call.sid) || (call.parent_call_sid ? recordingMap.get(call.parent_call_sid) : null) || null
        });
      }
    });

    let matchedEntities: any[] = [];
    const targetNumbersArray = Array.from(uniqueTargetNumbers).slice(0, 200); // Limit resolution to first 200 unique numbers to prevent timeouts
    const last10Digits = targetNumbersArray
      .map(num => num.replace(/[^\d]/g, '').slice(-10))
      .filter(n => n.length >= 7);

    if (last10Digits.length > 0) {
      const chunks: string[][] = [];
      // Chunk size of 20 keeps the generated URL under ~2200 chars (safe for 4KB limits)
      // while drastically reducing the number of queries to prevent 503/524 timeouts.
      for (let i = 0; i < last10Digits.length; i += 20) {
        chunks.push(last10Digits.slice(i, i + 20));
      }
      
      const chunkPromises = chunks.flatMap(chunk => {
        // NOTE: `%` wildcard must be `%25` inside `.or()` filters so it
        // survives URL decoding (see twilio/sms route for details).
        const leadOrQuery = chunk.map(num => `phone.ilike.%25${num}%25,secondary_phone.ilike.%25${num}%25`).join(',');
        const contractorOrQuery = chunk.map(num => `phone.ilike.%25${num}%25,secondary_phone.ilike.%25${num}%25,other_contact_numbers.ilike.%25${num}%25`).join(',');

        return [
          supabaseAdmin.from('leads').select('id, name, company, phone, secondary_phone').or(leadOrQuery),
          supabaseAdmin.from('contractors').select('id, name:contact_name, company:company_name, phone, secondary_phone, other_contact_numbers').or(contractorOrQuery)
        ];
      });
      
      // Execute in batches of 10 promises at a time to balance connection pool and speed
      for (let i = 0; i < chunkPromises.length; i += 10) {
        const batch = chunkPromises.slice(i, i + 10);
        const results = await Promise.all(batch);
        for (const res of results) {
          if (res.data) {
            const isContractor = res.data.length > 0 && 'other_contact_numbers' in res.data[0];
            const mappedData = res.data.map((d: any) => ({ ...d, entityType: isContractor ? 'contractor' : 'lead' }));
            matchedEntities = matchedEntities.concat(mappedData);
          }
        }
      }
    }

    const formatDuration = (seconds: number) => `${Math.floor(seconds / 60)}m ${seconds % 60}s`;

    repSummaries.forEach(rep => {
      // @ts-ignore
      rep.formattedDuration = formatDuration(rep.totalDuration);
      const avgDuration = rep.totalCalls > 0 ? Math.floor(rep.totalDuration / rep.totalCalls) : 0;
      // @ts-ignore
      rep.formattedAvgDuration = formatDuration(avgDuration);
      rep.logs.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
      
      rep.logs.forEach(log => {
        if (log.to) {
          const numToMatch = log.to.replace(/[^\d]/g, '').slice(-10);
          const matched = matchedEntities.find(l => {
            const p1 = l.phone ? l.phone.replace(/[^\d]/g, '') : '';
            const p2 = l.secondary_phone ? l.secondary_phone.replace(/[^\d]/g, '') : '';
            const p3 = l.other_contact_numbers ? l.other_contact_numbers.replace(/[^\d]/g, '') : '';
            return p1.includes(numToMatch) || p2.includes(numToMatch) || p3.includes(numToMatch);
          });
          if (matched) {
            log.leadId = matched.id;
            log.leadName = matched.company || matched.name || 'Unknown Entity';
            log.entityType = matched.entityType;
          }
        }
      });
    });

    // Super admin recordings are private: only Jake, or the super admin themselves, may listen.
    // Everyone else (including other super admins) gets the recording stripped.
    repSummaries.forEach(rep => {
      if (rep.role === 'super_admin') {
        const isSelf = !!requesterId && rep.id === requesterId;
        if (!isJake && !isSelf) {
          rep.logs.forEach((log: any) => {
            log.recordingUrl = null;
          });
        }
      }
    });

    const globalAvgDuration = totalGlobalCalls > 0 ? Math.floor(totalGlobalDuration / totalGlobalCalls) : 0;

    return NextResponse.json({
      stats: { 
        totalCalls: totalGlobalCalls, 
        totalDuration: formatDuration(totalGlobalDuration), 
        avgDuration: formatDuration(globalAvgDuration),
        activeUsers: activeUserIds.size,
        balance: `${currency === 'GBP' ? '£' : currency === 'USD' ? '$' : currency + ' '}${Math.abs(parseFloat(balance)).toFixed(2)}`
      },
      representatives: repSummaries
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
