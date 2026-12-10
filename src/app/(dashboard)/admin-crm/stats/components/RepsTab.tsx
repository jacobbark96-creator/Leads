"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle, BadgeCheck, ClipboardCheck, Crown, Flame, Handshake, LayoutGrid,
  Loader2, Medal, Phone, RefreshCw, Table2, Trophy, Undo2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  METRICS, MetricKey, RepTotals, aggregateByUser, formatDay, formatSeconds,
  metricLabel, monthKey, parseRepRows, previousMonthKey, shiftDay, ukToday,
} from '@/lib/repStats';

type Scope = 'yesterday' | 'this_month' | 'last_month' | 'total';

const SCOPES: { key: Scope; label: string }[] = [
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'total', label: 'Total' },
];

// Metrics it makes sense to rank and colour by.
const RANK_METRICS: MetricKey[] = ['dials', 'qualified', 'sold'];

const METRIC_ICON: Record<MetricKey, React.ComponentType<{ className?: string }>> = {
  dials: Phone,
  qualified: BadgeCheck,
  sold: Handshake,
  sat: ClipboardCheck,
  refunded: Undo2,
};

const METRIC_STYLE: Record<MetricKey, { icon: string; bg: string }> = {
  dials: { icon: 'text-indigo-600', bg: 'bg-indigo-50' },
  qualified: { icon: 'text-emerald-600', bg: 'bg-emerald-50' },
  sold: { icon: 'text-amber-600', bg: 'bg-amber-50' },
  sat: { icon: 'text-blue-600', bg: 'bg-blue-50' },
  refunded: { icon: 'text-rose-600', bg: 'bg-rose-50' },
};

const MEDALS = [
  { ring: 'ring-amber-300/70', from: 'from-amber-400', to: 'to-yellow-500', text: 'text-amber-500', icon: Crown, glow: 'shadow-amber-400/25' },
  { ring: 'ring-slate-300/70', from: 'from-slate-300', to: 'to-slate-500', text: 'text-slate-400', icon: Medal, glow: 'shadow-slate-400/20' },
  { ring: 'ring-orange-300/70', from: 'from-orange-300', to: 'to-amber-700', text: 'text-orange-500', icon: Medal, glow: 'shadow-orange-400/20' },
];

interface Sheet {
  headers: string[];
  rows: string[][];
}

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?';

function CountUp({ value, className }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    const from = fromRef.current;
    if (from === value) {
      setDisplay(value);
      return;
    }
    fromRef.current = value;
    const start = performance.now();
    const duration = 650;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={className}>{display.toLocaleString('en-GB')}</span>;
}

function Sparkline({ values }: { values: number[] }) {
  const width = 120;
  const height = 34;
  if (values.length < 2) return null;
  const points = values;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const range = max - min || 1;
  const step = width / (points.length - 1);
  const line = points
    .map((v, i) => `${(i * step).toFixed(1)},${(height - 3 - ((v - min) / range) * (height - 8)).toFixed(1)}`)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-8 w-full" preserveAspectRatio="none">
      <defs>
        <linearGradient id="spark-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#6366f1" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="spark-line" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <polygon points={`0,${height} ${line} ${width},${height}`} fill="url(#spark-area)" />
      <polyline points={line} fill="none" stroke="url(#spark-line)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PodiumCard({ rank, rep, metric, series }: { rank: number; rep: RepTotals; metric: MetricKey; series: number[] }) {
  const medal = MEDALS[rank];
  const Icon = medal.icon;
  const padding = rank === 0 ? 'pt-3 pb-7' : rank === 1 ? 'pt-6 pb-5' : 'pt-7 pb-4';
  const others = METRICS.filter(m => m.key !== metric).slice(0, 3);

  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: rank * 0.08, type: 'spring', stiffness: 210, damping: 24 }}
      whileHover={{ y: -6 }}
      className={`relative flex flex-col items-center rounded-2xl bg-white px-4 ${padding} text-center shadow-lg ring-1 ${medal.ring} ${medal.glow}`}
    >
      {rank === 0 && (
        <span className="absolute -top-3 rounded-full bg-gradient-to-r from-amber-400 to-yellow-500 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow">
          Top rep
        </span>
      )}
      <div className="relative mt-1">
        <div className={`flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br ${medal.from} ${medal.to} text-lg font-bold text-white shadow-md`}>
          {initials(rep.user)}
        </div>
        <span className={`absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow ring-1 ${medal.ring}`}>
          <Icon className={`h-3.5 w-3.5 ${medal.text}`} />
        </span>
      </div>

      <p className="mt-3 max-w-[9rem] truncate text-sm font-semibold text-gray-900" title={rep.user}>{rep.user}</p>
      <CountUp value={rep[metric]} className="mt-1 text-3xl font-bold tabular-nums text-gray-900" />
      <p className="text-[10px] font-medium uppercase tracking-wider text-gray-400">{metricLabel(metric)}</p>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        {others.map(m => (
          <span key={m.key} className="text-[11px] text-gray-500">
            <span className="font-semibold text-gray-800">{rep[m.key]}</span> {m.label.toLowerCase()}
          </span>
        ))}
      </div>

      <div className="mt-3 w-full max-w-[9rem]">
        <Sparkline values={series} />
      </div>
      <p className="mt-1 text-[10px] text-gray-400">{rep.days} day{rep.days === 1 ? '' : 's'} · {formatSeconds(rep.avgCallSeconds)} avg</p>
    </motion.div>
  );
}

function RepCard({ rank, rep, metric, series }: { rank: number; rep: RepTotals; metric: MetricKey; series: number[] }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(rank, 10) * 0.035 }}
      whileHover={{ y: -3 }}
      className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm transition-shadow hover:shadow-md"
    >
      <span className="w-6 shrink-0 text-center text-xs font-semibold text-gray-400">{rank + 1}</span>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-blue-600 text-xs font-bold text-white">
        {initials(rep.user)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-gray-900" title={rep.user}>{rep.user}</p>
        <p className="truncate text-[11px] text-gray-500">
          {rep.days} day{rep.days === 1 ? '' : 's'} · {formatSeconds(rep.avgCallSeconds)} avg
          {rep.sold > 0 && <span className="text-amber-600"> · {rep.sold} sold</span>}
        </p>
      </div>
      <div className="hidden w-24 shrink-0 sm:block">
        <Sparkline values={series} />
      </div>
      <div className="shrink-0 text-right">
        <p className="text-lg font-bold tabular-nums text-gray-900"><CountUp value={rep[metric]} /></p>
        <p className="text-[10px] font-medium uppercase tracking-wide text-gray-400">{metricLabel(metric)}</p>
      </div>
    </motion.div>
  );
}

export function RepsTab() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Sheet>({ headers: [], rows: [] });
  const [daily, setDaily] = useState<Sheet>({ headers: [], rows: [] });
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>('total');
  const [rankMetric, setRankMetric] = useState<MetricKey>('dials');
  const [view, setView] = useState<'visual' | 'data'>('visual');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    const fetchSheet = async (path: string): Promise<Sheet> => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(path, {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
        cache: 'no-store',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Failed to load ${path}`);
      return { headers: json.headers || [], rows: json.rows || [] };
    };

    const [summaryResult, dailyResult] = await Promise.allSettled([
      fetchSheet('/api/sheets/summary'),
      fetchSheet('/api/sheets/daily'),
    ]);

    if (summaryResult.status === 'fulfilled') setSummary(summaryResult.value);
    if (dailyResult.status === 'fulfilled') setDaily(dailyResult.value);
    if (summaryResult.status === 'rejected' && dailyResult.status === 'rejected') {
      setError((summaryResult.reason as Error)?.message || 'Failed to load the rep sheets');
    }

    setFetchedAt(new Date().toISOString());
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const dailyRows = useMemo(() => parseRepRows(daily.headers, daily.rows).filter(r => r.date), [daily]);
  const summaryRows = useMemo(() => parseRepRows(summary.headers, summary.rows), [summary]);
  const today = useMemo(() => ukToday(), []);

  const windowRows = useMemo(() => {
    if (scope === 'yesterday') {
      const yesterday = shiftDay(today, -1);
      return dailyRows.filter(r => r.date === yesterday);
    }
    if (scope === 'this_month') {
      const key = monthKey(today);
      return dailyRows.filter(r => r.date!.startsWith(key));
    }
    if (scope === 'last_month') {
      const key = previousMonthKey(today);
      return dailyRows.filter(r => r.date!.startsWith(key));
    }
    return dailyRows;
  }, [scope, dailyRows, today]);

  const dailyTotals = useMemo(() => aggregateByUser(windowRows), [windowRows]);
  const summaryTotals = useMemo(() => aggregateByUser(summaryRows), [summaryRows]);
  const summaryHasMetrics = useMemo(
    () => summaryTotals.some(t => t.dials || t.qualified || t.sold || t.sat || t.refunded),
    [summaryTotals]
  );

  // "Total" leans on the all-time Summary tab when it carries usable numbers,
  // otherwise it just sums every daily row.
  const usingSummary = scope === 'total' && summaryHasMetrics;

  const leaderboard = useMemo(() => {
    const base = usingSummary ? summaryTotals : dailyTotals;
    return [...base].sort(
      (a, b) => b[rankMetric] - a[rankMetric] || b.dials - a.dials || a.user.localeCompare(b.user)
    );
  }, [usingSummary, summaryTotals, dailyTotals, rankMetric]);

  // If the chosen metric is empty for every rep (e.g. the sheet has no dials
  // column), fall back to the first metric that does have data.
  useEffect(() => {
    if (!leaderboard.length) return;
    if (leaderboard.some(r => r[rankMetric] > 0)) return;
    const fallback = RANK_METRICS.find(m => leaderboard.some(r => r[m] > 0));
    if (fallback && fallback !== rankMetric) setRankMetric(fallback);
  }, [leaderboard, rankMetric]);

  const visibleLeaderboard = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? leaderboard.filter(r => r.user.toLowerCase().includes(q)) : leaderboard;
  }, [leaderboard, query]);

  const totals = useMemo(() => {
    const acc: Record<MetricKey, number> = { dials: 0, qualified: 0, sold: 0, sat: 0, refunded: 0 };
    for (const rep of visibleLeaderboard) for (const m of METRICS) acc[m.key] += rep[m.key];
    return acc;
  }, [visibleLeaderboard]);

  // Recent history used for the card sparklines, ranked metric per day.
  const seriesFor = useCallback(
    (user: string) => {
      const dates = Array.from(new Set(dailyRows.map(r => r.date!))).sort().slice(-14);
      const byDate = new Map(dailyRows.filter(r => r.user === user).map(r => [r.date!, r[rankMetric]]));
      return dates.map(d => byDate.get(d) ?? 0);
    },
    [dailyRows, rankMetric]
  );

  const heatDates = useMemo(() => {
    const dates = Array.from(new Set(dailyRows.map(r => r.date!))).sort();
    const cap = scope === 'total' ? 60 : scope === 'yesterday' ? 14 : 31;
    return dates.slice(-cap);
  }, [dailyRows, scope]);

  const heatInWindow = useMemo(() => {
    const set = new Set(heatDates);
    return dailyRows.filter(r => set.has(r.date!));
  }, [dailyRows, heatDates]);

  const heatUsers = useMemo(
    () => aggregateByUser(heatInWindow).sort((a, b) => b[rankMetric] - a[rankMetric] || a.user.localeCompare(b.user)),
    [heatInWindow, rankMetric]
  );

  const heatMap = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const r of heatInWindow) {
      if (!map.has(r.user)) map.set(r.user, new Map());
      map.get(r.user)!.set(r.date!, r[rankMetric]);
    }
    return map;
  }, [heatInWindow, rankMetric]);

  const heatMax = useMemo(() => {
    let max = 0;
    heatMap.forEach(days => days.forEach(v => { if (v > max) max = v; }));
    return max;
  }, [heatMap]);

  const filteredSummaryRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return summary.rows;
    return summary.rows.filter(row => row.some(cell => cell.toLowerCase().includes(q)));
  }, [summary.rows, query]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-gray-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        <span className="text-sm">Loading rep performance...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white p-6">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
        <div>
          <p className="text-sm font-semibold text-gray-900">Could not load rep statistics</p>
          <p className="mt-1 text-sm text-gray-500">{error}</p>
        </div>
      </div>
    );
  }

  const podium = visibleLeaderboard.slice(0, 3);
  const rest = visibleLeaderboard.slice(3);
  const podiumOrder = [podium[1], podium[0], podium[2]];

  return (
    <div className="space-y-5">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 px-5 py-5 sm:px-7 sm:py-6">
        <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-indigo-500/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 h-56 w-56 rounded-full bg-cyan-400/20 blur-3xl" />

        <div className="relative flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
              <Trophy className="h-5 w-5 text-amber-300" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-white">Rep Performance</h3>
              <p className="text-xs text-indigo-200/80">
                {visibleLeaderboard.length} rep{visibleLeaderboard.length === 1 ? '' : 's'}
                {fetchedAt ? ` · updated ${new Date(fetchedAt).toLocaleTimeString('en-GB')}` : ''}
              </p>
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search rep"
              className="w-36 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-sm text-white placeholder-indigo-200/60 focus:border-white/40 focus:outline-none"
            />
            <div className="flex rounded-lg bg-white/10 p-0.5 ring-1 ring-white/15">
              <button
                onClick={() => setView('visual')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${view === 'visual' ? 'bg-white/90 text-slate-900' : 'text-indigo-100 hover:text-white'}`}
              >
                <LayoutGrid className="h-3.5 w-3.5" /> Visual
              </button>
              <button
                onClick={() => setView('data')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${view === 'data' ? 'bg-white/90 text-slate-900' : 'text-indigo-100 hover:text-white'}`}
              >
                <Table2 className="h-3.5 w-3.5" /> Data
              </button>
            </div>
            <button
              onClick={load}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-indigo-100 transition-colors hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>

        {/* Time slider */}
        <div className="relative mt-5 flex w-full max-w-md rounded-xl bg-white/10 p-1 ring-1 ring-white/15 backdrop-blur">
          {SCOPES.map(s => (
            <button
              key={s.key}
              onClick={() => setScope(s.key)}
              className={`relative flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm ${scope === s.key ? 'text-slate-900' : 'text-indigo-100 hover:text-white'}`}
            >
              {scope === s.key && (
                <motion.span
                  layoutId="scope-pill"
                  className="absolute inset-0 rounded-lg bg-white shadow"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative z-10">{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      {view === 'data' ? (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 px-4 py-3">
            <h3 className="text-sm font-semibold text-gray-900">Summary sheet</h3>
            <p className="text-xs text-gray-500">
              {filteredSummaryRows.length} row{filteredSummaryRows.length === 1 ? '' : 's'} straight from the spreadsheet
            </p>
          </div>
          {summary.headers.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-500">The Summary tab is empty.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    {summary.headers.map((header, i) => (
                      <th key={i} className="whitespace-nowrap px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredSummaryRows.map((row, rowIndex) => (
                    <tr key={rowIndex} className="border-b border-gray-100 last:border-0 hover:bg-gray-50/70">
                      {row.map((cell, colIndex) => (
                        <td
                          key={colIndex}
                          className={`whitespace-nowrap px-4 py-2 ${colIndex === 0 ? 'font-medium text-gray-900' : 'text-gray-600'}`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredSummaryRows.length === 0 && (
                <div className="py-12 text-center text-sm text-gray-500">No rows match “{query}”.</div>
              )}
            </div>
          )}
        </div>
      ) : visibleLeaderboard.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center">
          <Flame className="mx-auto h-8 w-8 text-gray-300" />
          <p className="mt-3 text-sm font-semibold text-gray-900">No rep data for this period</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-gray-500">
            Daily history comes from the “Daily Rep Stats” tab. Publish it to the web as CSV and set
            <code className="mx-1 rounded bg-gray-100 px-1 py-0.5 text-[11px]">GOOGLE_SHEETS_DAILY_CSV_URL</code>
            to unlock the leaderboard and heatmap.
          </p>
        </div>
      ) : (
        <>
          {/* Totals strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {METRICS.map(m => {
              const Icon = METRIC_ICON[m.key];
              const style = METRIC_STYLE[m.key];
              return (
                <div key={m.key} className="rounded-xl border border-gray-200 bg-white p-3.5">
                  <div className="flex items-center gap-2">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${style.bg}`}>
                      <Icon className={`h-3.5 w-3.5 ${style.icon}`} />
                    </span>
                    <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{m.label}</span>
                  </div>
                  <CountUp value={totals[m.key]} className="mt-2 block text-2xl font-bold tabular-nums text-gray-900" />
                </div>
              );
            })}
          </div>

          {/* Rank-by control */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-gray-500">Rank &amp; colour by</span>
            <div className="flex rounded-lg border border-gray-200 bg-white p-0.5">
              {RANK_METRICS.map(m => (
                <button
                  key={m}
                  onClick={() => setRankMetric(m)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${rankMetric === m ? 'bg-indigo-600 text-white' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  {metricLabel(m)}
                </button>
              ))}
            </div>
            {usingSummary && <span className="text-xs text-gray-400">All-time totals from the Summary tab</span>}
          </div>

          {/* Podium */}
          {podium.length > 0 && (
            <div className="grid grid-cols-3 items-end gap-3 sm:gap-4">
              {podiumOrder.map((rep, i) => {
                const rank = [1, 0, 2][i];
                if (!rep) return <div key={i} />;
                return <PodiumCard key={rep.user} rank={rank} rep={rep} metric={rankMetric} series={seriesFor(rep.user)} />;
              })}
            </div>
          )}

          {/* Everyone else */}
          {rest.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {rest.map((rep, i) => (
                <RepCard key={rep.user} rank={i + 3} rep={rep} metric={rankMetric} series={seriesFor(rep.user)} />
              ))}
            </div>
          )}

          {/* Heatmap */}
          {heatUsers.length > 0 && heatDates.length > 1 && (
            <div className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">Rep × day heatmap</h3>
                  <p className="text-xs text-gray-500">
                    {metricLabel(rankMetric)} per day ·{' '}
                    {scope === 'yesterday' ? 'last 14 days' : scope === 'total' ? 'last 60 days' : 'selected period'}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-gray-400">
                  <span>0</span>
                  <span className="h-2.5 w-24 rounded-full" style={{ background: 'linear-gradient(90deg,#f1f5f9,rgba(79,70,229,0.45),rgba(79,70,229,1))' }} />
                  <span>{heatMax}</span>
                </div>
              </div>

              <div className="mt-3 overflow-x-auto pb-1">
                <div className="min-w-max">
                  <div className="flex items-end">
                    <div className="w-32 shrink-0" />
                    {heatDates.map(d => (
                      <div key={d} className="w-6 shrink-0 text-center text-[9px] text-gray-400" title={formatDay(d)}>
                        {Number(d.slice(8, 10))}
                      </div>
                    ))}
                  </div>
                  {heatUsers.map(u => (
                    <div key={u.user} className="mt-0.5 flex items-center">
                      <div className="w-32 shrink-0 truncate pr-2 text-xs font-medium text-gray-700" title={u.user}>
                        {u.user}
                      </div>
                      {heatDates.map(d => {
                        const value = heatMap.get(u.user)?.get(d) ?? 0;
                        const intensity = heatMax ? value / heatMax : 0;
                        return (
                          <div
                            key={d}
                            className="w-6 shrink-0 px-[1px]"
                            title={`${u.user} · ${formatDay(d)} · ${value} ${metricLabel(rankMetric)}`}
                          >
                            <div
                              className="h-5 rounded-[3px] transition-transform hover:scale-110"
                              style={{
                                backgroundColor: value === 0 ? '#f1f5f9' : `rgba(79,70,229,${(0.12 + intensity * 0.88).toFixed(3)})`,
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
