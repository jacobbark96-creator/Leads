'use client';

import React, { useMemo } from 'react';
import { Store, Phone, MapPin, MousePointerClick, Eye, Star } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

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

const fmtNum = (n: number) => {
  if (!isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return Math.round(n).toLocaleString();
};

// Google Business Profile insights — the interactions that drive local calls/visits.
export default function GbpInsights({ gbp, accent }: { gbp: GbpRow[]; accent: string }) {
  const rows = useMemo(
    () => [...(gbp || [])].sort((a, b) => (a.metric_date < b.metric_date ? -1 : 1)),
    [gbp]
  );

  const totals = useMemo(() => {
    const t = { views: 0, searches: 0, calls: 0, direction_requests: 0, website_clicks: 0 };
    rows.forEach((r) => {
      t.views += Number(r.views) || 0;
      t.searches += Number(r.searches) || 0;
      t.calls += Number(r.calls) || 0;
      t.direction_requests += Number(r.direction_requests) || 0;
      t.website_clicks += Number(r.website_clicks) || 0;
    });
    return t;
  }, [rows]);

  const latest = rows[rows.length - 1];
  const chartData = rows.slice(-30).map((r) => ({
    label: r.metric_date.slice(5),
    views: Number(r.views) || 0,
    searches: Number(r.searches) || 0,
  }));

  if (!rows.length) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2 mb-4">
          <Store className="w-4 h-4 text-gray-400" />
          Google Business Profile
        </h2>
        <div className="py-10 text-center text-xs font-semibold text-gray-300">No GBP data yet</div>
      </div>
    );
  }

  const tiles = [
    { label: 'Calls', value: fmtNum(totals.calls), icon: Phone, colour: 'text-emerald-500' },
    { label: 'Directions', value: fmtNum(totals.direction_requests), icon: MapPin, colour: 'text-blue-500' },
    { label: 'Website clicks', value: fmtNum(totals.website_clicks), icon: MousePointerClick, colour: 'text-purple-500' },
    { label: 'Profile views', value: fmtNum(totals.views), icon: Eye, colour: 'text-amber-500' },
  ];

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
          <Store className="w-4 h-4 text-gray-400" />
          Google Business Profile
        </h2>
        {latest?.avg_rating != null && (
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-600">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            {Number(latest.avg_rating).toFixed(1)}
            <span className="text-gray-400 font-semibold">({latest.review_count || 0} reviews)</span>
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {tiles.map((t) => (
          <div key={t.label} className="p-3 rounded-xl bg-gray-50 border border-gray-100">
            <t.icon className={`w-4 h-4 mb-2 ${t.colour}`} />
            <div className="text-lg font-black text-gray-900 tracking-tight">{t.value}</div>
            <div className="text-[9px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">{t.label}</div>
          </div>
        ))}
      </div>

      <div className="h-40">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 5, right: 5, left: -24, bottom: 0 }}>
            <defs>
              <linearGradient id="gbpViews" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accent} stopOpacity={0.3} />
                <stop offset="100%" stopColor={accent} stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gbpSearch" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#94a3b8" stopOpacity={0.25} />
                <stop offset="100%" stopColor="#94a3b8" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} interval={4} />
            <YAxis tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={40} />
            <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #F1F5F9', fontSize: 12, fontWeight: 600 }} />
            <Area type="monotone" dataKey="views" name="Views" stroke={accent} strokeWidth={2} fill="url(#gbpViews)" />
            <Area type="monotone" dataKey="searches" name="Searches" stroke="#94a3b8" strokeWidth={2} fill="url(#gbpSearch)" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
