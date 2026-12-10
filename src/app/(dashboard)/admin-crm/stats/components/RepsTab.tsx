"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { Loader2, RefreshCw, Search, AlertCircle } from 'lucide-react';

// Values that look like numbers (optionally with £, %, commas or spaces) are
// right-aligned so the table reads like a report.
function isNumeric(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^[£$€]?\s*-?[\d,]+(\.\d+)?\s*%?$/.test(trimmed);
}

export function RepsTab() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    fetchSummary();
  }, []);

  const fetchSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/sheets/summary', {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load the Summary tab');
      setHeaders(json.headers || []);
      setRows(json.rows || []);
      setFetchedAt(json.fetchedAt || null);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(row => row.some(cell => cell.toLowerCase().includes(q)));
  }, [rows, query]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-gray-400">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span className="text-sm">Loading Summary...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-6 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-semibold text-gray-900">Could not load the Summary tab</p>
          <p className="text-sm text-gray-500 mt-1">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-gray-100">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Reps</h3>
          <p className="text-xs text-gray-500">
            {filtered.length} row{filtered.length === 1 ? '' : 's'} from the Summary tab
            {fetchedAt ? ` · updated ${new Date(fetchedAt).toLocaleTimeString('en-GB')}` : ''}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search"
              className="pl-8 pr-3 py-1.5 w-44 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
            />
          </div>
          <button
            onClick={fetchSummary}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-gray-700 border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {headers.length === 0 ? (
        <div className="py-16 text-center text-sm text-gray-500">The Summary tab is empty.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                {headers.map((header, i) => (
                  <th
                    key={i}
                    className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 whitespace-nowrap"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-gray-100 last:border-0 hover:bg-gray-50/70">
                  {headers.map((_, colIndex) => {
                    const cell = row[colIndex] ?? '';
                    return (
                      <td
                        key={colIndex}
                        className={`px-4 py-2 whitespace-nowrap ${isNumeric(cell) ? 'text-right tabular-nums' : 'text-left'} ${
                          colIndex === 0 ? 'font-medium text-gray-900' : 'text-gray-600'
                        }`}
                      >
                        {cell}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="py-12 text-center text-sm text-gray-500">No rows match “{query}”.</div>
          )}
        </div>
      )}
    </div>
  );
}
