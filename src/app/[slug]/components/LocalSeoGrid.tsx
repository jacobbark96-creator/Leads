'use client';

import React, { useMemo, useState } from 'react';
import { MapPin, Navigation } from 'lucide-react';

type GridCell = {
  keyword: string;
  row_index: number;
  col_index: number;
  position: number | null;
  grid_size: number | null;
  lat?: number | null;
  lng?: number | null;
  checked_at?: string | null;
};

function cellColour(position: number | null): string {
  if (position == null) return '#e2e8f0';
  if (position <= 3) return '#10b981'; // top 3 — green
  if (position <= 10) return '#facc15'; // page 1 — yellow
  if (position <= 20) return '#fb923c'; // page 2 — orange
  return '#ef4444'; // 20+ — red
}

const LEGEND = [
  { label: '1–3', colour: '#10b981' },
  { label: '4–10', colour: '#facc15' },
  { label: '11–20', colour: '#fb923c' },
  { label: '20+', colour: '#ef4444' },
  { label: '—', colour: '#e2e8f0' },
];

// Local SEO grid ranking map — a heatmap of rankings across a geographic grid,
// the same way local ranking tools (Local Falcon, etc.) visualise proximity.
export default function LocalSeoGrid({ grid, accent }: { grid: GridCell[]; accent: string }) {
  const keywords = useMemo(() => {
    const set = new Set<string>();
    (grid || []).forEach((c) => c.keyword && set.add(c.keyword));
    return Array.from(set);
  }, [grid]);

  const [active, setActive] = useState<string>('');
  const selected = active || keywords[0] || '';

  const cells = useMemo(
    () => (grid || []).filter((c) => c.keyword === selected),
    [grid, selected]
  );

  const size = useMemo(() => {
    if (!cells.length) return 0;
    return Math.max(...cells.map((c) => c.grid_size || Math.max(c.row_index, c.col_index) + 1), 1);
  }, [cells]);

  const matrix = useMemo(() => {
    const m: (GridCell | null)[][] = Array.from({ length: size }, () => Array(size).fill(null));
    cells.forEach((c) => {
      if (c.row_index < size && c.col_index < size) m[c.row_index][c.col_index] = c;
    });
    return m;
  }, [cells, size]);

  const positions = cells.map((c) => c.position).filter((p): p is number => p != null);
  const avg = positions.length ? positions.reduce((a, b) => a + b, 0) / positions.length : null;
  const top3 = positions.filter((p) => p <= 3).length;
  const centreIdx = Math.floor((size - 1) / 2);

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
          <MapPin className="w-4 h-4 text-gray-400" />
          Local Ranking Grid
        </h2>
        {keywords.length > 1 && (
          <select
            value={selected}
            onChange={(e) => setActive(e.target.value)}
            className="text-[11px] font-bold text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none"
          >
            {keywords.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
        )}
      </div>

      {cells.length ? (
        <>
          <div className="flex flex-wrap gap-4 mb-4">
            <Stat label="Avg. grid rank" value={avg != null ? avg.toFixed(1) : '—'} accent={accent} />
            <Stat label="Top 3 points" value={`${top3}/${positions.length}`} accent={accent} />
            <Stat label="Grid" value={`${size}×${size}`} accent={accent} />
          </div>

          <div className="relative">
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-[9px] font-black uppercase tracking-[0.3em] text-gray-300 rotate-[-90deg]">
                Scan radius
              </div>
            </div>

            <div className="flex justify-center">
              <div
                className="grid gap-1 p-2 bg-gray-50 rounded-2xl border border-gray-100"
                style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`, maxWidth: 420 }}
              >
                {matrix.map((row, r) =>
                  row.map((cell, c) => {
                    const isCentre = r === centreIdx && c === centreIdx;
                    return (
                      <div
                        key={`${r}-${c}`}
                        className="relative aspect-square rounded-lg flex items-center justify-center text-[11px] font-black transition-transform hover:scale-110"
                        style={{
                          backgroundColor: cellColour(cell?.position ?? null),
                          color: cell?.position != null && cell.position > 10 ? '#fff' : '#0f172a',
                        }}
                        title={cell ? `${cell.keyword} · rank ${cell.position ?? '—'}${cell.lat != null ? ` · ${cell.lat}, ${cell.lng}` : ''}` : 'No data'}
                      >
                        {cell?.position ?? ''}
                        {isCentre && (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-gray-900 ring-2 ring-white" />
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 mt-4">
            {LEGEND.map((l) => (
              <span key={l.label} className="inline-flex items-center gap-1.5 text-[10px] font-bold text-gray-500">
                <span className="w-3 h-3 rounded" style={{ backgroundColor: l.colour }} />
                {l.label}
              </span>
            ))}
          </div>

          <div className="flex items-center justify-center gap-1.5 mt-3 text-[9px] font-bold text-gray-300 uppercase tracking-widest">
            <Navigation className="w-3 h-3" />
            Dark dot = business location · cells = scan points
          </div>
        </>
      ) : (
        <div className="py-10 text-center text-xs font-semibold text-gray-300">No grid data yet</div>
      )}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className="flex-1 min-w-[100px] px-3 py-2 rounded-xl bg-gray-50 border border-gray-100">
      <div className="text-lg font-black text-gray-900 tracking-tight">{value}</div>
      <div className="text-[9px] font-bold uppercase tracking-widest" style={{ color: accent }}>{label}</div>
    </div>
  );
}
