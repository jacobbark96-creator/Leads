'use client';

import React, { useMemo } from 'react';
import { Link2, TrendingUp, ExternalLink } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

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

const fmtNum = (n: number) => {
  if (!isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return Math.round(n).toLocaleString();
};

// Backlinks & referring domains + domain authority trend.
export default function BacklinksPanel({
  backlinks,
  domainMetrics,
  accent,
}: {
  backlinks: Backlink[];
  domainMetrics: DomainMetric[];
  accent: string;
}) {
  const links = useMemo(
    () => [...(backlinks || [])].sort((a, b) => (b.domain_authority || 0) - (a.domain_authority || 0)),
    [backlinks]
  );

  const metrics = useMemo(
    () => [...(domainMetrics || [])].sort((a, b) => (a.metric_date < b.metric_date ? -1 : 1)),
    [domainMetrics]
  );

  const chartData = metrics.slice(-45).map((m) => ({
    label: m.metric_date.slice(5),
    da: m.domain_authority != null ? Number(m.domain_authority) : null,
    rds: m.referring_domains != null ? Number(m.referring_domains) : null,
  }));

  const latest = metrics[metrics.length - 1];
  const first = metrics[0];
  const daDelta = latest?.domain_authority != null && first?.domain_authority != null
    ? Number(latest.domain_authority) - Number(first.domain_authority)
    : null;
  const feedfollow = links.filter((l) => l.link_type === 'follow').length;

  const stats = [
    { label: 'Domain Authority', value: latest?.domain_authority != null ? Number(latest.domain_authority).toFixed(0) : '—', delta: daDelta },
    { label: 'Referring Domains', value: latest?.referring_domains != null ? fmtNum(Number(latest.referring_domains)) : String(links.length) },
    { label: 'Total Backlinks', value: latest?.backlinks_count != null ? fmtNum(Number(latest.backlinks_count)) : '—' },
    { label: 'Follow links', value: `${feedfollow}/${links.length}` },
  ];

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
          <Link2 className="w-4 h-4 text-gray-400" />
          Backlinks & Authority
        </h2>
        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">90-day trend</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {stats.map((s) => (
          <div key={s.label} className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <div className="text-lg font-black text-gray-900 tracking-tight flex items-center gap-1">
              {s.value}
              {s.delta != null && s.delta !== 0 && (
                <span className={`text-[10px] font-bold ${s.delta >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                  {s.delta >= 0 ? '▲' : '▼'}{Math.abs(s.delta).toFixed(1)}
                </span>
              )}
            </div>
            <div className="text-[9px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">{s.label}</div>
          </div>
        ))}
      </div>

      {chartData.length > 1 && (
        <div className="h-40 mb-5">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 5, right: 5, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} interval={6} />
              <YAxis yAxisId="left" tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={32} />
              <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={32} />
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #F1F5F9', fontSize: 12, fontWeight: 600 }} />
              <Line yAxisId="left" type="monotone" dataKey="da" name="Domain Authority" stroke={accent} strokeWidth={2} dot={false} />
              <Line yAxisId="right" type="monotone" dataKey="rds" name="Referring Domains" stroke="#94a3b8" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {links.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50/60">
                <th className="px-3 py-2 text-[9px] font-bold text-gray-400 uppercase tracking-widest">Referring domain</th>
                <th className="px-3 py-2 text-[9px] font-bold text-gray-400 uppercase tracking-widest">Anchor</th>
                <th className="px-3 py-2 text-[9px] font-bold text-gray-400 uppercase tracking-widest text-center">DA</th>
                <th className="px-3 py-2 text-[9px] font-bold text-gray-400 uppercase tracking-widest text-center">Type</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {links.slice(0, 10).map((l) => (
                <tr key={l.source_url} className="hover:bg-gray-50/70 transition-colors">
                  <td className="px-3 py-2.5">
                    <a
                      href={l.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-bold text-gray-800 hover:text-gray-900"
                    >
                      {l.source_domain}
                      <ExternalLink className="w-3 h-3 text-gray-300" />
                    </a>
                  </td>
                  <td className="px-3 py-2.5 text-[11px] font-medium text-gray-500 max-w-[180px] truncate">
                    {l.anchor_text || '—'}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span className="inline-flex items-center justify-center min-w-7 h-6 px-1.5 rounded-lg bg-gray-900 text-white text-[10px] font-black">
                      {l.domain_authority ?? '—'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                        l.link_type === 'follow' ? 'bg-emerald-50 text-emerald-600' : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      {l.link_type}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="py-8 text-center text-xs font-semibold text-gray-300 flex items-center justify-center gap-2">
          <TrendingUp className="w-4 h-4" /> No backlinks tracked yet
        </div>
      )}
    </div>
  );
}
