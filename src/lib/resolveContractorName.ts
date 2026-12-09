import type { SupabaseClient } from '@supabase/supabase-js';

// Contractor statuses that mean the record is effectively "deleted" / no longer
// an active business. These are deprioritised in caller-ID / contact-name
// resolution so a phone number that has been moved to a new profile resolves to
// the active one rather than the stale one.
const DEAD_CONTRACTOR_STATUSES = ['offboarded'];

const isValidName = (name?: string | null) =>
  !!name && typeof name === 'string' && !name.toLowerCase().includes('unknown');

const contractorDisplayName = (c: { company_name?: string | null; contact_name?: string | null }) =>
  isValidName(c.company_name) ? c.company_name : isValidName(c.contact_name) ? c.contact_name : null;

/**
 * Resolve a contractor's display name from a fuzzy phone-number match.
 *
 * Prefers an active (non-offboarded) contractor. If every match is offboarded,
 * falls back to the first match so callers still get a name instead of a raw
 * number.
 */
export async function resolveContractorName(
  supabase: SupabaseClient,
  fuzzyNum: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('contractors')
    .select('contact_name, company_name, status')
    .or(`phone.ilike.${fuzzyNum},secondary_phone.ilike.${fuzzyNum},other_contact_numbers.ilike.${fuzzyNum}`)
    .limit(10);

  if (!data || data.length === 0) return null;

  const active = (data as Array<{ status?: string | null } & { company_name?: string | null; contact_name?: string | null }>)
    .find((c) => !DEAD_CONTRACTOR_STATUSES.includes((c.status || '').toLowerCase()));

  const chosen = active ?? data[0];
  return contractorDisplayName(chosen as { company_name?: string | null; contact_name?: string | null });
}
