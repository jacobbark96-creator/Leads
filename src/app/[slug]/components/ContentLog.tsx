'use client';

import React, { useMemo } from 'react';
import { FileText, ExternalLink } from 'lucide-react';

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

const fmtNum = (n: number) => {
  if (!isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return Math.round(n).toLocaleString();
};

const typeLabel = (t: string) =>
  ({ article: 'Article', blog: 'Blog', landing: 'Landing page', page: 'Page', guide: 'Guide', case_study: 'Case study' }[
    (t || '').toLowerCase()
  ] || (t || 'Content').replace(/_/g, ' '));

const statusStyle = (s: string) => {
  const v = (s || '').toLowerCase();
  if (v === 'published') return 'bg-emerald-50 text-emerald-600';
  if (v === 'draft') return 'bg-gray-100 text-gray-500';
  if (v === 'scheduled') return 'bg-amber-50 text-amber-600';
  return 'bg-blue-50 text-blue-600';
};

const fmtDate = (d: string | null) => {
  if (!d) return '—';
  const parsed = new Date(d);
  return isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

// Content / published-articles log — a record of everything shipped for the client.
export default function ContentLog({ content, accent }: { content: ContentItem[]; accent: string }) {
  const rows = useMemo(
    () => [...(content || [])].sort((a, b) => ((a.published_at || '') < (b.published_at || '') ? 1 : -1)),
    [content]
  );

  const totalWords = rows.reduce((s, r) => s + (Number(r.word_count) || 0), 0);
  const published = rows.filter((r) => (r.status || '').toLowerCase() === 'published').length;

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-50 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
          <FileText className="w-4 h-4 text-gray-400" />
          Content & Published Articles
        </h2>
        {rows.length > 0 && (
          <div className="flex items-center gap-3 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
            <span>{published} published</span>
            <span className="text-gray-300">·</span>
            <span>{fmtNum(totalWords)} words</span>
          </div>
        )}
      </div>

      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-gray-50/60">
                <th className="px-5 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em]">Title</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em]">Type</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em]">Target</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em] text-center">Words</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em] text-center">Status</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-400 uppercase tracking-[0.15em] text-right">Published</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((c) => (
                <tr key={c.title} className="hover:bg-gray-50/70 transition-colors">
                  <td className="px-5 py-3 max-w-[280px]">
                    {c.url ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-gray-900 hover:underline"
                      >
                        <span className="truncate">{c.title}</span>
                        <ExternalLink className="w-3 h-3 text-gray-300 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-xs font-bold text-gray-900">{c.title}</span>
                    )}
                    {c.author && <div className="text-[10px] font-semibold text-gray-400 mt-0.5">{c.author}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md" style={{ backgroundColor: `${accent}1a`, color: accent }}>
                      {typeLabel(c.content_type)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[11px] font-semibold text-gray-500 max-w-[160px] truncate">
                    {c.target_keyword || '—'}
                  </td>
                  <td className="px-4 py-3 text-center text-xs font-semibold text-gray-500">
                    {c.word_count != null ? fmtNum(Number(c.word_count)) : '—'}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded ${statusStyle(c.status)} uppercase tracking-wide`}>
                      {c.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-[11px] font-semibold text-gray-400 whitespace-nowrap">
                    {fmtDate(c.published_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="py-12 text-center text-xs font-semibold text-gray-300">No content published yet</div>
      )}
    </div>
  );
}
