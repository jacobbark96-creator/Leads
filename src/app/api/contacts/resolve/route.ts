import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { resolveContractorName } from '@/lib/resolveContractorName';

export const runtime = 'edge';

export async function POST(req: Request) {
  try {
    const { numbers } = await req.json();
    if (!numbers || !Array.isArray(numbers) || numbers.length === 0) {
      return NextResponse.json({ error: 'Missing numbers array' }, { status: 400 });
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const nameMap: Record<string, string> = {};
    const numbersToProcess = numbers.filter(n => {
      const clean = String(n).replace(/[^\d]/g, '').slice(-10);
      return clean.length >= 7;
    });

    if (numbersToProcess.length === 0) {
      return NextResponse.json({ nameMap });
    }

    const isValidName = (name?: string | null) => name && typeof name === 'string' && !name.toLowerCase().includes('unknown');

    // Resolve a single number via the find_lead_by_phone RPC for leads, then a
    // direct contractors query for contractors.
    const resolveOne = async (originalNum: string): Promise<string | null> => {
      const cleanNum = String(originalNum).replace(/[^\d]/g, '').slice(-10);

      // Try leads via RPC (bypasses PostgREST ilike encoding bug)
      const { data: lead } = await supabase
        .rpc('find_lead_by_phone', { p_phone_digits: cleanNum });

      if (lead && lead.length > 0) {
        const l = lead[0];
        const name = isValidName(l.name) ? l.name : l.company;
        if (isValidName(name)) return name as string;
      }

      // Try contractors via direct column match (phones are now normalized, so
      // a simple suffix match on the normalized column works without ilike).
      // Prefers active (non-offboarded) contractors over stale profiles.
      const name = await resolveContractorName(supabase, `%25${cleanNum}%25`);
      if (name) return name;

      return null;
    };

    // Process in parallel chunks so large inboxes don't resolve one-by-one.
    const CHUNK_SIZE = 10;
    for (let i = 0; i < numbersToProcess.length; i += CHUNK_SIZE) {
      const chunk = numbersToProcess.slice(i, i + CHUNK_SIZE);
      const results = await Promise.all(
        chunk.map(async (num) => [num, await resolveOne(num)] as const)
      );
      for (const [num, name] of results) {
        if (name) nameMap[num] = name;
      }
    }

    return NextResponse.json({ nameMap });
  } catch (error: any) {
    console.error('Error resolving contacts:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
