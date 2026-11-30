'use client';

import React from 'react';
import { Target } from 'lucide-react';

type LeadSource = {
  source: string;
  medium: string | null;
  sessions: number;
  conversions: number;
  leads: number;
  revenue: number;
};

const fmtNum = (n: number) => {
  if (!isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return Math.round(n).toLocaleString();
};
const fmtMoney = (n: number) => `£${Math.round(n || 0).toLocaleString()}`;

const label = (s: LeadSource) => {
  const source = (s.source || 'unknown').replace(/^\w/, (c) => c.toUpperCase());
  return s.medium && s.medium !== '(none)' ? `${source} · ${s.medium.replace(/_/g, ' ')}` : source;
};

// Lead-source attribution — which channels actually drive leads & revenue.
export default function LeadSourceAttribution({ sources, accent }: { sources: LeadSource[]; accent: string }) {
  const rows = React.useMemo(
    () => [...(sources || [])].sort((a, b) => (b.leads || 0) - (a.leads || 0)),
    [sources]
  );

  const totalLeads = rows.reduce((s, r) => s + (Number(r.leads) || 0), 0);
  const totalRevenue = rows.reduce((s, r) => s + (Number(r.revenue) || 0), 0);
  const maxLeads = Math.max(...rows.map((r) => Number(r.leads) || 0), 1);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
          <Target className="w-4 h-4 text-gray-400" />
          Lead-Source Attribution
        </h2>
        <div className="flex items-center gap-3 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
          <span>{fmtNum(totalLeads)} leads</span>
          <span className="text-emerald-600">{fmtMoney(totalRevenue)}</span>
        </div>
      </div>

      {rows.length ? (
        <div className="space-y-3">
          {rows.map((s) => {
            const share = totalLeads > 0 ? ((Number(s.leads) || 0) / totalLeads) * 100 : 0;
            const width = Math.max(3, ((Number(s.leads) || 0) / maxLeads) * 100);
            return (
              <div key={`${s.source}-${s.medium}`}>
                <div className="flex items-center justify-between mb-1.5 gap-3">
                  <span className="text-[11px] font-bold text-gray-700 truncate">{label(s)}</span>
                  <span className="flex items-center gap-3 shrink-0">
                    <span className="text-[10px] font-semibold text-gray-400">{fmtNum(Number(s.sessions) || 0)} sess</span>
                    <span className="text-xs font-black text-gray-900">{fmtNum(Number(s.leads) || 0)}</span>
                    <span className="text-[10px] font-bold text-emerald-600 w-16 text-right">{fmtMoney(Number(s.revenue) || 0)}</span>
                  </span>
                </div>
                <div className="h-2 bg-gray-50 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{ width: `${width}%`, backgroundColor: accent }}
                  />
                </div>
                <div className="text-[9px] font-bold text-gray-300 mt-1 text-right">{share.toFixed(0)}% of leads</div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="py-10 text-center text-xs font-semibold text-gray-300">No attribution data yet</div>
      )}
    </div>
  );
}
