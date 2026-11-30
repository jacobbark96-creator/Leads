'use client';

import React, { useEffect, useState } from 'react';
import { Activity, Radio } from 'lucide-react';

type RealtimePage = { path: string; users: number };

// Live "active users right now" widget. Polls the GA4-backed realtime endpoint
// every 15s and renders a pulsing live badge. Sits directly above the trend chart.
export default function RealtimeVisitors({ slug, accent }: { slug: string; accent: string }) {
  const [users, setUsers] = useState<number | null>(null);
  const [source, setSource] = useState<string>('');
  const [topPages, setTopPages] = useState<RealtimePage[]>([]);
  const [bump, setBump] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const res = await fetch(`/api/seo/realtime?slug=${encodeURIComponent(slug)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled) return;
        setUsers(json.activeUsers ?? 0);
        setSource(json.source || '');
        setTopPages(Array.isArray(json.topPages) ? json.topPages.slice(0, 3) : []);
        setBump(true);
        setTimeout(() => !cancelled && setBump(false), 700);
      } catch {
        /* non-fatal */
      }
    };

    load();
    const id = setInterval(load, 15000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [slug]);

  const isLive = source === 'ga4';

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ backgroundColor: `${accent}1a` }}
            >
              <Activity className="w-5 h-5" style={{ color: accent }} />
            </div>
            <span className="absolute -top-0.5 -right-0.5 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
            </span>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span
                className={`text-3xl font-black tracking-tight text-gray-900 transition-transform duration-500 ${
                  bump ? 'scale-110' : 'scale-100'
                }`}
              >
                {users == null ? '—' : users.toLocaleString()}
              </span>
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                active right now
              </span>
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Radio className="w-3 h-3 text-emerald-500" />
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                {source === 'simulated' ? 'Estimated live traffic' : source === 'snapshot' ? 'Last snapshot' : 'GA4 Realtime'}
              </span>
            </div>
          </div>
        </div>

        {topPages.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {topPages.map((p) => (
              <span
                key={p.path}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-100 text-[10px] font-bold text-gray-600"
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: accent }} />
                <span className="max-w-[140px] truncate">{p.path}</span>
                <span className="text-gray-400">{p.users}</span>
              </span>
            ))}
          </div>
        )}

        {!isLive && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gray-100 text-[10px] font-bold text-gray-500 uppercase tracking-wider">
            Connect GA4 for true live data
          </span>
        )}
      </div>
    </div>
  );
}
