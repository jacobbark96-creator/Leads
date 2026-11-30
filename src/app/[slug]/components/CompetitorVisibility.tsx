'use client';

import React from 'react';
import { Trophy } from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';

type Competitor = {
  domain: string;
  name: string | null;
  visibility_share: number;
  avg_position: number | null;
  keyword_overlap: number | null;
  is_client: boolean;
};

const PALETTE = ['#94a3b8', '#cbd5e1', '#bae6fd', '#ddd6fe', '#fde68a', '#fecaca', '#bbf7d0'];

// Competitor visibility (share of voice) — pie + ranked list.
export default function CompetitorVisibility({ competitors, accent }: { competitors: Competitor[]; accent: string }) {
  const rows = React.useMemo(
    () => [...(competitors || [])].sort((a, b) => (b.visibility_share || 0) - (a.visibility_share || 0)),
    [competitors]
  );

  const data = rows.map((c) => ({ name: c.name || c.domain, value: Number(c.visibility_share) || 0, is_client: c.is_client }));
  const clientRow = rows.find((r) => r.is_client);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
          <Trophy className="w-4 h-4 text-gray-400" />
          Competitor Visibility Share
        </h2>
        {clientRow && (
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
            You: <span style={{ color: accent }}>{Number(clientRow.visibility_share).toFixed(1)}%</span>
          </span>
        )}
      </div>

      {rows.length ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data} dataKey="value" nameKey="name" innerRadius={46} outerRadius={78} paddingAngle={2} stroke="none">
                  {data.map((d, i) => (
                    <Cell key={i} fill={d.is_client ? accent : PALETTE[i % PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #F1F5F9', fontSize: 12, fontWeight: 600 }}
                  formatter={(v: any) => [`${Number(v).toFixed(1)}%`, 'Visibility']}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-2">
            {rows.map((c) => (
              <div key={c.domain} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-gray-50 border border-gray-100">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.is_client ? accent : '#cbd5e1' }} />
                  <div className="min-w-0">
                    <div className={`text-[11px] font-bold truncate ${c.is_client ? 'text-gray-900' : 'text-gray-600'}`}>
                      {c.name || c.domain}
                    </div>
                    <div className="text-[9px] font-semibold text-gray-400">
                      {c.keyword_overlap ? `${c.keyword_overlap} shared keywords` : 'Your site'}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-black text-gray-900">{Number(c.visibility_share).toFixed(1)}%</div>
                  <div className="text-[9px] font-bold text-gray-400">
                    {c.avg_position != null ? `pos ${Number(c.avg_position).toFixed(1)}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="py-10 text-center text-xs font-semibold text-gray-300">No competitor data yet</div>
      )}
    </div>
  );
}
