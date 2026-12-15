'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Eye, EyeOff, Lock, Loader2, TrendingUp, TrendingDown, Minus, Search,
  MousePointer2, Globe, Target, DollarSign, ShoppingCart, BarChart3,
  LogOut, RefreshCw, Activity, Plug, CheckCircle2, XCircle, ArrowUpRight, FileText,
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts';
import RealtimeVisitors from './components/RealtimeVisitors';
import ConversionFunnel from './components/ConversionFunnel';
import LeadSourceAttribution from './components/LeadSourceAttribution';
import CompetitorVisibility from './components/CompetitorVisibility';
import LocalSeoGrid from './components/LocalSeoGrid';
import GbpInsights from './components/GbpInsights';
import BacklinksPanel from './components/BacklinksPanel';
import ContentLog from './components/ContentLog';

type ClientInfo = {
  id: string;
  slug: string;
  name: string;
  company_name?: string | null;
  logo_url?: string | null;
  accent_color?: string | null;
  website?: string | null;
};

type Metric = {
  metric_date: string;
  provider: string;
  impressions: number;
  clicks: number;
  sessions: number;
  conversions: number;
  spend: number;
  revenue: number;
  avg_position: number | null;
};

type Keyword = {
  id: string;
  keyword: string;
  search_volume: number;
  position: number | null;
  previous_position: number | null;
  url: string | null;
  country: string | null;
};

type Integration = { provider: string; label: string | null; status: string; last_synced_at: string | null; last_error?: string | null };

type GridCell = {
  keyword: string;
  row_index: number;
  col_index: number;
  position: number | null;
  grid_size: number | null;
  lat?: number | null;
  lng?: number | null;
};

type GbpRow = {
  metric_date: string;
  views: number;
  searches: number;
  calls: number;
  direction_requests: number;
  website_clicks: number;
  avg_rating: number | null;
  review_count: number;
};

type Backlink = {
  source_domain: string;
  source_url: string;
  target_url: string | null;
  anchor_text: string | null;
  domain_authority: number | null;
  page_authority: number | null;
  spam_score: number | null;
  link_type: string;
  is_live: boolean;
};

type DomainMetric = {
  metric_date: string;
  domain_authority: number | null;
  referring_domains: number | null;
  backlinks_count: number | null;
  organic_traffic: number | null;
};

type ContentItem = {
  title: string;
  url: string | null;
  content_type: string;
  target_keyword: string | null;
  word_count: number | null;
  status: string;
  author: string | null;
  published_at: string | null;
};

type FunnelStage = { stage: string; step_order: number; value: number };

type LeadSource = {
  source: string;
  medium: string | null;
  sessions: number;
  conversions: number;
  leads: number;
  revenue: number;
};

type Competitor = {
  domain: string;
  name: string | null;
  visibility_share: number;
  avg_position: number | null;
  keyword_overlap: number | null;
  is_client: boolean;
};

type DashboardData = {
  metrics: Metric[];
  keywords: Keyword[];
  integrations: Integration[];
  grid: GridCell[];
  gbp: GbpRow[];
  backlinks: Backlink[];
  domainMetrics: DomainMetric[];
  content: ContentItem[];
  funnel: FunnelStage[];
  leadSources: LeadSource[];
  competitors: Competitor[];
  generatedAt: string;
};

// Which data source is authoritative for each metric (avoids double counting
// when several integrations report overlapping fields).
const CANONICAL: Record<string, string> = {
  sessions: 'ga4',
  conversions: 'ga4',
  revenue: 'ga4',
  spend: 'google_ads',
  impressions: 'search_console',
  clicks: 'search_console',
  avg_position: 'search_console',
};

const fmtNum = (n: number) => {
  if (!isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return Math.round(n).toLocaleString();
};

const fmtMoney = (n: number) => `£${(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

export default function SeoDashboardClient({
  slug,
  initialClient,
}: {
  slug: string;
  initialClient: ClientInfo;
}) {
  const [status, setStatus] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [data, setData] = useState<DashboardData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [live, setLive] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string>('');

  const accent = initialClient.accent_color || '#2563eb';

  const fetchData = useCallback(async () => {
    setLoadingData(true);
    try {
      const res = await fetch(`/api/seo/data?slug=${encodeURIComponent(slug)}`, { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        setData({
          metrics: json.metrics || [],
          keywords: json.keywords || [],
          integrations: json.integrations || [],
          grid: json.grid || [],
          gbp: json.gbp || [],
          backlinks: json.backlinks || [],
          domainMetrics: json.domainMetrics || [],
          content: json.content || [],
          funnel: json.funnel || [],
          leadSources: json.leadSources || [],
          competitors: json.competitors || [],
          generatedAt: json.generatedAt,
        });
        setUpdatedAt(new Date().toLocaleTimeString());
      }
    } catch {
      /* non-fatal */
    } finally {
      setLoadingData(false);
    }
  }, [slug]);

  // Initial session check
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/seo/session?slug=${encodeURIComponent(slug)}`, { cache: 'no-store' });
        const json = await res.json();
        if (cancelled) return;
        if (json.authenticated) {
          setStatus('unlocked');
        } else {
          setStatus('locked');
        }
      } catch {
        if (!cancelled) setStatus('locked');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Load data + subscribe to live updates once unlocked
  useEffect(() => {
    if (status !== 'unlocked') return;
    fetchData();

    const channel = supabase
      .channel(`seo:${initialClient.id}`)
      .on('broadcast', { event: 'change' }, () => {
        fetchData();
      })
      .subscribe((s) => setLive(s === 'SUBSCRIBED'));

    // Safety net: poll in case realtime isn't enabled on the project.
    const poll = setInterval(fetchData, 30000);

    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [status, fetchData, initialClient.id]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/seo/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, password }),
      });
      if (res.ok) {
        setPassword('');
        setStatus('unlocked');
      } else if (res.status === 401) {
        setError('Incorrect password. Please try again.');
      } else {
        setError('Something went wrong. Please try again.');
      }
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/seo/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug }),
    });
    setData(null);
    setStatus('locked');
  };

  if (status === 'checking') {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
      </div>
    );
  }

  if (status === 'locked') {
    return (
      <PasswordGate
        client={initialClient}
        accent={accent}
        password={password}
        setPassword={setPassword}
        showPassword={showPassword}
        setShowPassword={setShowPassword}
        error={error}
        submitting={submitting}
        onSubmit={handleLogin}
      />
    );
  }

  return (
    <Dashboard
      client={initialClient}
      accent={accent}
      data={data}
      loadingData={loadingData}
      live={live}
      updatedAt={updatedAt}
      onRefresh={fetchData}
      onLogout={handleLogout}
    />
  );
}

// ---------------------------------------------------------------------------
// Password gate
// ---------------------------------------------------------------------------
function PasswordGate({
  client, accent, password, setPassword, showPassword, setShowPassword, error, submitting, onSubmit,
}: {
  client: ClientInfo;
  accent: string;
  password: string;
  setPassword: (v: string) => void;
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  error: string;
  submitting: boolean;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <div className="min-h-screen bg-[#F9FAFB] flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="bg-white rounded-3xl border border-gray-100 shadow-xl shadow-gray-200/40 p-8">
          <div className="flex flex-col items-center text-center mb-6">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-white text-xl font-black mb-4 shadow-lg"
              style={{ backgroundColor: accent }}
            >
              {client.logo_url ? (
                <img src={client.logo_url} alt={client.name} className="w-full h-full object-contain rounded-2xl bg-white" />
              ) : (
                client.name.charAt(0).toUpperCase()
              )}
            </div>
            <h1 className="text-lg font-black tracking-tight text-gray-900">{client.name}</h1>
            <p className="text-xs font-medium text-gray-400 mt-1">Performance dashboard · password required</p>
          </div>

          <form onSubmit={onSubmit} className="space-y-3">
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-300" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoFocus
                className="w-full pl-9 pr-10 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900/10 focus:border-gray-300"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {error && <p className="text-xs font-semibold text-red-500 text-center">{error}</p>}

            <button
              type="submit"
              disabled={submitting || !password}
              className="w-full py-3 rounded-xl text-sm font-bold text-white transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              style={{ backgroundColor: accent }}
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'View dashboard'}
            </button>
          </form>
        </div>
        <p className="text-center text-[10px] font-bold text-gray-300 uppercase tracking-[0.2em] mt-6">
          Powered by Openlead
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
function Dashboard({
  client, accent, data, loadingData, live, updatedAt, onRefresh, onLogout,
}: {
  client: ClientInfo;
  accent: string;
  data: DashboardData | null;
  loadingData: boolean;
  live: boolean;
  updatedAt: string;
  onRefresh: () => void;
  onLogout: () => void;
}) {
  const [metricView, setMetricView] = useState<'sessions' | 'clicks' | 'impressions' | 'conversions' | 'spend' | 'revenue'>('sessions');

  const byProvider = useMemo(() => {
    const map: Record<string, Metric[]> = {};
    for (const m of data?.metrics || []) {
      (map[m.provider] ||= []).push(m);
    }
    return map;
  }, [data]);

  const seriesFor = useCallback(
    (field: string) => {
      const preferred = CANONICAL[field];
      let rows = byProvider[preferred];
      if (!rows || !rows.length) {
        for (const p of Object.keys(byProvider)) {
          if (byProvider[p].some((r) => Number((r as any)[field]) > 0)) {
            rows = byProvider[p];
            break;
          }
        }
      }
      return (rows || [])
        .filter((r) => (r as any)[field] !== null && (r as any)[field] !== undefined)
        .map((r) => ({ date: r.metric_date, value: Number((r as any)[field]) || 0 }))
        .sort((a, b) => (a.date < b.date ? -1 : 1));
    },
    [byProvider]
  );

  const total = useCallback((field: string) => seriesFor(field).reduce((s, p) => s + p.value, 0), [seriesFor]);

  const avgPosition = useMemo(() => {
    const s = seriesFor('avg_position');
    if (!s.length) return null;
    return s.reduce((a, p) => a + p.value, 0) / s.length;
  }, [seriesFor]);

  const chartData = useMemo(() => {
    const s = seriesFor(metricView);
    return s.slice(-30).map((p) => ({ ...p, label: p.date.slice(5) }));
  }, [seriesFor, metricView]);

  const totalKeywords = data?.keywords?.length || 0;
  const top10 = data?.keywords?.filter((k) => (k.position ?? 999) <= 10).length || 0;
  const improved = data?.keywords?.filter((k) => k.position != null && k.previous_position != null && k.position < k.previous_position).length || 0;

  const kpis = [
    { key: 'sessions', label: 'Organic Sessions', value: fmtNum(total('sessions')), icon: Globe, color: 'text-blue-500' },
    { key: 'clicks', label: 'Clicks', value: fmtNum(total('clicks')), icon: MousePointer2, color: 'text-emerald-500' },
    { key: 'impressions', label: 'Impressions', value: fmtNum(total('impressions')), icon: BarChart3, color: 'text-amber-500' },
    { key: 'conversions', label: 'Conversions', value: fmtNum(total('conversions')), icon: ShoppingCart, color: 'text-purple-500' },
    { key: 'revenue', label: 'Revenue', value: fmtMoney(total('revenue')), icon: DollarSign, color: 'text-emerald-600' },
    { key: 'spend', label: 'Ad Spend', value: fmtMoney(total('spend')), icon: TrendingUp, color: 'text-red-500' },
    { key: 'avg_position', label: 'Avg. Position', value: avgPosition != null ? avgPosition.toFixed(1) : '—', icon: Target, color: 'text-cyan-500' },
  ];

  const metricTabs: { key: typeof metricView; label: string }[] = [
    { key: 'sessions', label: 'Sessions' },
    { key: 'clicks', label: 'Clicks' },
    { key: 'impressions', label: 'Impressions' },
    { key: 'conversions', label: 'Conversions' },
    { key: 'spend', label: 'Spend' },
    { key: 'revenue', label: 'Revenue' },
  ];

  const hasData = (data?.metrics?.length || 0) > 0 || (data?.keywords?.length || 0) > 0;

  return (
    <div className="min-h-screen bg-[#F9FAFB]">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/80 backdrop-blur-md border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-black shrink-0 overflow-hidden"
              style={{ backgroundColor: accent }}
            >
              {client.logo_url ? (
                <img src={client.logo_url} alt={client.name} className="w-full h-full object-contain bg-white" />
              ) : (
                client.name.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-black tracking-tight text-gray-900 truncate">{client.name}</h1>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">SEO Performance</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                live ? 'bg-emerald-50 text-emerald-600' : 'bg-gray-100 text-gray-500'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${live ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`} />
              {live ? 'Live' : 'Updating'}
            </span>
            <a
              href={`/${client.slug}/report`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold text-gray-600 hover:bg-gray-50 transition-colors border border-gray-200"
              title="Open print-ready white-label report"
            >
              <FileText className="w-3.5 h-3.5" />
              Report
            </a>
            <button onClick={onRefresh} className="p-2 text-gray-400 hover:text-gray-900 transition-colors" title="Refresh">
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={onLogout} className="p-2 text-gray-400 hover:text-red-500 transition-colors" title="Sign out">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {!hasData && !loadingData && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gray-50 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4 text-gray-300" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-black text-gray-900">Your dashboard is being set up</div>
              <div className="text-[11px] text-gray-500">
                Live data will appear as soon as your analytics and ad accounts are connected. This page updates automatically.
              </div>
            </div>
          </div>
        )}

        <>
            {/* KPI grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {kpis.map((kpi) => (
                <div key={kpi.key} className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <div className="p-2 bg-gray-50 rounded-xl">
                      <kpi.icon className={`w-4 h-4 ${kpi.color}`} />
                    </div>
                  </div>
                  <div className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">{kpi.value}</div>
                  <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-1">{kpi.label}</div>
                </div>
              ))}
              <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="p-2 bg-gray-50 rounded-xl">
                    <Search className="w-4 h-4 text-gray-500" />
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">{totalKeywords}</div>
                <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-1">Tracked Keywords</div>
              </div>
            </div>

            {/* Live visitors (GA4 realtime) */}
            <RealtimeVisitors slug={client.slug} accent={accent} />

            {/* Chart */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-gray-400" />
                  Last 30 days
                </h2>
                <div className="flex flex-wrap gap-1">
                  {metricTabs.map((t) => (
                    <button
                      key={t.key}
                      onClick={() => setMetricView(t.key)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                        metricView === t.key ? 'text-white' : 'text-gray-500 hover:bg-gray-50'
                      }`}
                      style={metricView === t.key ? { backgroundColor: accent } : undefined}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-64">
                {chartData.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="seoFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={accent} stopOpacity={0.35} />
                          <stop offset="100%" stopColor={accent} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={48} />
                      <Tooltip
                        contentStyle={{ borderRadius: 12, border: '1px solid #F1F5F9', fontSize: 12, fontWeight: 600 }}
                        formatter={(v: any) => [fmtNum(Number(v)), '']}
                      />
                      <Area type="monotone" dataKey="value" stroke={accent} strokeWidth={2} fill="url(#seoFill)" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs font-semibold text-gray-300">
                    No data for this metric yet
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              {/* Keywords */}
              <div className="xl:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-50 flex items-center justify-between">
                  <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
                    <Search className="w-4 h-4 text-gray-400" />
                    Keyword Rankings
                  </h2>
                  <div className="flex items-center gap-3 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                    <span>{top10} in top 10</span>
                    <span className="text-emerald-500">{improved} ↑</span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  {data?.keywords?.length ? (
                    <table className="w-full text-left">
                      <thead>
                        <tr className="bg-gray-50/50">
                          <th className="px-5 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em]">Keyword</th>
                          <th className="px-4 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em]">Volume</th>
                          <th className="px-4 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em]">Position</th>
                          <th className="px-4 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em]">Change</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {data.keywords.slice(0, 25).map((k) => {
                          const delta =
                            k.position != null && k.previous_position != null
                              ? k.previous_position - k.position
                              : null;
                          return (
                            <tr key={k.id} className="hover:bg-gray-50/70 transition-colors">
                              <td className="px-5 py-3">
                                <span className="text-xs font-bold text-gray-900">{k.keyword}</span>
                              </td>
                              <td className="px-4 py-3 text-xs font-semibold text-gray-500">{fmtNum(k.search_volume)}</td>
                              <td className="px-4 py-3">
                                <span className="inline-flex items-center justify-center min-w-7 h-7 px-2 rounded-lg bg-gray-900 text-white text-[11px] font-black">
                                  {k.position ?? '—'}
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                {delta == null ? (
                                  <Minus className="w-3.5 h-3.5 text-gray-300" />
                                ) : delta > 0 ? (
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-600">
                                    <TrendingUp className="w-3.5 h-3.5" /> {delta}
                                  </span>
                                ) : delta < 0 ? (
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-red-500">
                                    <TrendingDown className="w-3.5 h-3.5" /> {Math.abs(delta)}
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-bold text-gray-400">0</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    <div className="py-12 text-center text-xs font-semibold text-gray-300">No keywords tracked yet</div>
                  )}
                </div>
              </div>

              {/* Integrations */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <h2 className="text-sm font-black text-gray-900 flex items-center gap-2 mb-4">
                  <Plug className="w-4 h-4 text-gray-400" />
                  Connected Sources
                </h2>
                <div className="space-y-2">
                  {data?.integrations?.length ? (
                    data.integrations.map((i) => (
                      <div
                        key={i.provider}
                        className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-100"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-gray-800 truncate">{i.label || providerName(i.provider)}</div>
                          <div className={`text-[10px] font-semibold truncate ${i.status === 'error' ? 'text-red-500' : 'text-gray-400'}`} title={i.last_error || undefined}>
                            {i.status === 'error' && i.last_error
                              ? i.last_error
                              : i.last_synced_at
                              ? `Synced ${new Date(i.last_synced_at).toLocaleDateString()}`
                              : 'Awaiting first sync'}
                          </div>
                        </div>
                        {i.status === 'connected' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : i.status === 'error' ? (
                          <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                        ) : (
                          <span className="text-[10px] font-bold text-gray-400 uppercase">{i.status}</span>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="text-xs font-semibold text-gray-300 py-6 text-center">No sources connected yet</p>
                  )}
                </div>

                {client.website && (
                  <a
                    href={client.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-gray-200 text-[11px] font-bold text-gray-600 hover:bg-gray-50 transition-colors"
                  >
                    Visit website <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>

            {/* Local SEO — grid rankings + Google Business Profile */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <LocalSeoGrid grid={data?.grid || []} accent={accent} />
              <GbpInsights gbp={data?.gbp || []} accent={accent} />
            </div>

            {/* Conversion funnel + lead-source attribution + competitor share */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              <ConversionFunnel funnel={data?.funnel || []} accent={accent} />
              <LeadSourceAttribution sources={data?.leadSources || []} accent={accent} />
              <CompetitorVisibility competitors={data?.competitors || []} accent={accent} />
            </div>

            {/* Backlinks & authority */}
            <BacklinksPanel
              backlinks={data?.backlinks || []}
              domainMetrics={data?.domainMetrics || []}
              accent={accent}
            />

            {/* Content / published-articles log */}
            <ContentLog content={data?.content || []} accent={accent} />
        </>

        <p className="text-center text-[10px] font-bold text-gray-300 uppercase tracking-[0.2em] pt-2 pb-6">
          Powered by Openlead {updatedAt ? `· Updated ${updatedAt}` : ''}
        </p>
      </main>
    </div>
  );
}

function providerName(p: string) {
  const names: Record<string, string> = {
    ga4: 'Google Analytics 4',
    google_ads: 'Google Ads',
    meta: 'Meta (Facebook/Instagram)',
    search_console: 'Google Search Console',
    rank_tracker: 'Rank Tracker',
    aggregate: 'All Sources',
    other: 'Other',
  };
  return names[p] || p;
}
