import { notFound } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import SeoDashboardClient from './SeoDashboardClient';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

// Public, password-gated SEO dashboards live at the root, e.g. /closecooper.
// Static routes (login, about, …) take priority over this dynamic segment,
// so only slugs that map to an active SEO client render a dashboard.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
  const { data } = await supabaseAdmin
    .from('seo_clients')
    .select('name')
    .eq('slug', slug?.toLowerCase())
    .eq('is_active', true)
    .maybeSingle();

  return {
    title: data?.name ? `${data.name} — Performance Dashboard` : 'Performance Dashboard',
    robots: { index: false, follow: false },
  };
}

export default async function SeoSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const normalized = (slug || '').toLowerCase();

  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: client } = await supabaseAdmin
    .from('seo_clients')
    .select('id, slug, name, company_name, logo_url, accent_color, website')
    .eq('slug', normalized)
    .eq('is_active', true)
    .maybeSingle();

  if (!client) notFound();

  return <SeoDashboardClient slug={client.slug} initialClient={client} />;
}
