'use client';

import React from 'react';
import { Filter } from 'lucide-react';

type FunnelStage = { stage: string; step_order: number; value: number };

const fmtNum = (n: number) => {
  if (!isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return Math.round(n).toLocaleString();
};

// Goal / conversion funnel — stage-by-stage drop-off with conversion rates.
export default function ConversionFunnel({ funnel, accent }: { funnel: FunnelStage[]; accent: string }) {
  const stages = React.useMemo(
    () => [...(funnel || [])].sort((a, b) => (a.step_order || 0) - (b.step_order || 0)),
    [funnel]
  );

  if (!stages.length) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2 mb-4">
          <Filter className="w-4 h-4 text-gray-400" />
          Goal / Conversion Funnel
        </h2>
        <div className="py-10 text-center text-xs font-semibold text-gray-300">No funnel data yet</div>
      </div>
    );
  }

  const max = Math.max(...stages.map((s) => Number(s.value) || 0), 1);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
          <Filter className="w-4 h-4 text-gray-400" />
          Goal / Conversion Funnel
        </h2>
        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
          {stages.length} stages
        </span>
      </div>

      <div className="space-y-3">
        {stages.map((s, i) => {
          const value = Number(s.value) || 0;
          const width = Math.max(2, (value / max) * 100);
          const prev = i > 0 ? Number(stages[i - 1].value) || 0 : null;
          const rate = prev && prev > 0 ? (value / prev) * 100 : null;
          const opacity = Math.max(0.35, 1 - i * 0.11);

          return (
            <div key={s.stage}>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-bold text-gray-700">{s.stage}</span>
                <span className="flex items-center gap-2">
                  <span className="text-xs font-black text-gray-900">{fmtNum(value)}</span>
                  {rate != null && (
                    <span className="text-[10px] font-bold text-gray-400">{rate.toFixed(1)}%</span>
                  )}
                </span>
              </div>
              <div className="h-6 bg-gray-50 rounded-lg overflow-hidden">
                <div
                  className="h-full rounded-lg transition-all duration-700 flex items-center justify-end pr-2"
                  style={{ width: `${width}%`, backgroundColor: accent, opacity }}
                >
                  {width > 18 && (
                    <span className="text-[10px] font-black text-white/90">{Math.round(width)}%</span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
