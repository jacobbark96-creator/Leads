import { supabaseAdmin } from '@/lib/supabaseAdmin';

/**
 * Shared helpers for the "Smartlead" campaign pack.
 *
 * Any lead captured from a Smartlead campaign — whether via BCC email capture
 * or the Smartlead webhook — is dropped into one auto-created pack so reps see
 * them in the calling queue.
 */

export const CAMPAIGN_SOURCE = 'smartlead';
export const CAMPAIGN_PACK_NAME = process.env.SMARTLEAD_PACK_NAME || 'Smartlead';

export interface CampaignPack {
  id: string;
  division_id: string | null;
}

export async function findOrCreateCampaignPack(): Promise<CampaignPack | null> {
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

  const totalCount = total ?? 0;
  const calledCount = called ?? 0;

  await supabaseAdmin
    .from('lead_packs')
    .update({
      total_leads: totalCount,
      leads_called: calledCount,
      leads_remaining: Math.max(0, totalCount - calledCount),
    })
    .eq('id', packId);
}

/**
 * Adds a lead to the campaign pack (idempotent — never duplicates a membership)
 * and refreshes the pack counters. Pass an existing pack to avoid a lookup.
 */
export async function addLeadToCampaignPack(
  leadId: string,
  pack?: CampaignPack | null
): Promise<CampaignPack | null> {
  const resolved = pack ?? (await findOrCreateCampaignPack());
  if (!resolved) return null;

  const { error } = await supabaseAdmin
    .from('lead_pack_memberships')
    .upsert(
      { lead_pack_id: resolved.id, lead_id: leadId, status: 'uncalled' },
      { onConflict: 'lead_pack_id,lead_id', ignoreDuplicates: true }
    );
  if (error) console.error('Failed to add lead to campaign pack:', error);

  await refreshPackStats(resolved.id);
  return resolved;
}
