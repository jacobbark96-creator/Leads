"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { startOfMonth, endOfMonth, subMonths, format } from 'date-fns';
import { Loader2, X, Search, MessagesSquare, AlertTriangle, TrendingDown, Layers } from 'lucide-react';
import { formatRole } from '@/lib/utils';
import Link from 'next/link';
import { hierarchy, pack } from 'd3-hierarchy';

type Segment = 'all' | 'residential' | 'commercial';

interface TopicAgg {
  topic: string;
  category: string;
  count: number;
  objectionCount: number;
  sentiment: { positive: number; neutral: number; negative: number };
  reps: Record<string, number>;
  leads: Set<string>;
  phrases: string[];
}

interface MissedLead {
  leadId: string;
  name: string;
  company: string | null;
  status: string | null;
  leadType: string | null;
  repIds: string[];
  receptiveCount: number;
  lastAt: string;
}

const CATEGORY_COLORS: Record<string, string> = {
  Price: '#EF4444',
  Timing: '#F59E0B',
  Authority: '#8B5CF6',
  Trust: '#3B82F6',
  Competition: '#EC4899',
  Financing: '#10B981',
  Technical: '#6B7280',
  Interest: '#22C55E',
  Logistics: '#14B8A6',
  Other: '#9CA3AF',
};

const COMPLETED_STATUSES = ['qualified', 'sold', 'won'];

// A lead counts as residential when its property type mentions "residential",
// regardless of the stored lead_type. building_type is free-text, so match loosely.
function isResidentialProperty(buildingType: string | null | undefined): boolean {
  return !!buildingType && buildingType.toLowerCase().includes('resid');
}

function effectiveSegment(
  lead: { lead_type?: string | null; building_type?: string | null } | null | undefined
): Segment | null {
  if (!lead) return null;
  if (isResidentialProperty(lead.building_type)) return 'residential';
  const lt = (lead.lead_type || '').toLowerCase();
  return lt === 'residential' || lt === 'commercial' ? lt : null;
}

// Fold near-identical topic labels into one bucket so bubbles reflect true
// frequency. "Not interested" and "No interest" normalise to the same key, as
// do "Rented premises" and "Rent the premises".
const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'for', 'and', 'or', 'in', 'on', 'at', 'is', 'are',
  'was', 'were', 'be', 'been', 'with', 'our', 'their', 'they', 'it', 'its', 'this',
  'that', 'about', 'as', 'by', 'from', 'but', 'if', 'so', 'we', 'he', 'she', 'has',
  'have', 'had', 'do', 'does', 'did', 'his', 'her', 'them', 'my', 'me',
]);

// Negation is meaningful but worded many ways.
const TOKEN_ALIASES: Record<string, string> = {
  no: 'neg', not: 'neg', none: 'neg', never: 'neg', non: 'neg', without: 'neg',
  cant: 'neg', cannot: 'neg', isnt: 'neg', arent: 'neg', dont: 'neg', doesnt: 'neg',
};

function stemWord(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  if (w.endsWith('e') && w.length > 3) return w.slice(0, -1);
  return w;
}

function canonicalTopicKey(label: string): string {
  const tokens = label
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => TOKEN_ALIASES[t] || t)
    .filter((t) => t === 'neg' || !STOPWORDS.has(t))
    .map(stemWord)
    .filter(Boolean);
  if (tokens.length === 0) return label.trim().toLowerCase();
  return Array.from(new Set(tokens)).sort().join('|');
}

function getRange(tf: string): { start: Date | null; end: Date | null } {
  const now = new Date();
  switch (tf) {
    case 'last_month':
      return { start: startOfMonth(subMonths(now, 1)), end: endOfMonth(subMonths(now, 1)) };
    case 'last_3_months':
      return { start: startOfMonth(subMonths(now, 3)), end: endOfMonth(now) };
    case 'this_year':
      return { start: new Date(now.getFullYear(), 0, 1), end: new Date(now.getFullYear(), 11, 31) };
    case 'all':
      return { start: null, end: null };
    case 'this_month':
    default:
      return { start: startOfMonth(now), end: endOfMonth(now) };
  }
}

const CANVAS_W = 900;
const CANVAS_H = 520;

export function GranularityTab() {
  const [loading, setLoading] = useState(true);
  const [timeframe, setTimeframe] = useState('all');
  const [segment, setSegment] = useState<Segment>('all');
  const [topics, setTopics] = useState<TopicAgg[]>([]);
  const [missed, setMissed] = useState<MissedLead[]>([]);
  const [userMap, setUserMap] = useState<Record<string, string>>({});
  const [totals, setTotals] = useState({ mentions: 0, objections: 0 });
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [leadNames, setLeadNames] = useState<Record<string, string>>({});
  const [userQuery, setUserQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [userList, setUserList] = useState<{ id: string; name: string; role: string | null }[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeframe, segment, selectedUser]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { start, end } = getRange(timeframe);

      // --- Topic mentions ---
      let q = supabase
        .from('lead_note_insights')
        .select('topic, category, is_objection, sentiment, rep_user_id, lead_id, raw_phrase, lead_type, note_created_at');
      if (start) q = q.gte('note_created_at', start.toISOString());
      if (end) q = q.lte('note_created_at', end.toISOString());
      if (selectedUser) q = q.eq('rep_user_id', selectedUser);

      const { data: allRows, error } = await q.limit(10000);
      if (error) throw error;

      // Property type lives on `leads`, not on the insights table, so membership
      // of a segment is resolved against the lead's building_type. A lead whose
      // building_type mentions "residential" counts as Residential even when its
      // stored lead_type is commercial.
      let segById: Record<string, Segment | null> = {};
      if (segment !== 'all') {
        const leadIds = Array.from(
          new Set((allRows || []).map((r: any) => r.lead_id).filter(Boolean))
        );
        for (let i = 0; i < leadIds.length; i += 200) {
          const { data: ls } = await supabase
            .from('leads')
            .select('id, lead_type, building_type')
            .in('id', leadIds.slice(i, i + 200));
          (ls || []).forEach((l: any) => {
            segById[l.id] = effectiveSegment(l);
          });
        }
      }
      const rows = (allRows || []).filter(
        (r: any) => segment === 'all' || segById[r.lead_id] === segment
      );

      const map = new Map<string, TopicAgg>();
      const labelCounts = new Map<string, Map<string, number>>();
      let objections = 0;
      rows.forEach((r: any) => {
        const label = (r.topic || '').trim();
        if (!label) return;
        // Fold near-identical topics (case, plurals, word order, synonyms) into one bubble.
        const key = canonicalTopicKey(label);
        let agg = map.get(key);
        if (!agg) {
          agg = {
            topic: label,
            category: r.category || 'Other',
            count: 0,
            objectionCount: 0,
            sentiment: { positive: 0, neutral: 0, negative: 0 },
            reps: {},
            leads: new Set<string>(),
            phrases: [],
          };
          map.set(key, agg);
        }
        const counts = labelCounts.get(key) || new Map<string, number>();
        counts.set(label, (counts.get(label) || 0) + 1);
        labelCounts.set(key, counts);
        agg.count++;
        if (r.is_objection) {
          agg.objectionCount++;
          objections++;
        }
        const s = r.sentiment === 'positive' ? 'positive' : r.sentiment === 'negative' ? 'negative' : 'neutral';
        agg.sentiment[s]++;
        if (r.rep_user_id) agg.reps[r.rep_user_id] = (agg.reps[r.rep_user_id] || 0) + 1;
        if (r.lead_id) agg.leads.add(r.lead_id);
        if (r.raw_phrase && agg.phrases.length < 12) agg.phrases.push(r.raw_phrase);
      });

      // Name each merged bubble after its most frequently seen label.
      map.forEach((agg, key) => {
        const counts = labelCounts.get(key);
        if (!counts) return;
        let best = agg.topic;
        let bestN = -1;
        counts.forEach((n, lbl) => {
          if (n > bestN) {
            bestN = n;
            best = lbl;
          }
        });
        agg.topic = best;
      });

      const aggregated = Array.from(map.values()).sort((a, b) => b.count - a.count);

      // --- Staff names + roles (for rep attribution and the user filter) ---
      const { data: users } = await supabase.from('users').select('id, name, role');
      const names: Record<string, string> = {};
      const list: { id: string; name: string; role: string | null }[] = [];
      (users || []).forEach((u: any) => {
        names[u.id] = u.name || 'Unknown';
        if (u.role && u.role !== 'client') {
          list.push({ id: u.id, name: u.name || 'Unknown', role: u.role });
        }
      });
      setUserList(list.sort((a, b) => a.name.localeCompare(b.name)));

      // --- Receptive but never converted ---
      let nq = supabase
        .from('lead_notes')
        .select('id, lead_id, user_id, created_at')
        .eq('insights_receptive', true)
        .not('lead_id', 'is', null);
      if (start) nq = nq.gte('created_at', start.toISOString());
      if (end) nq = nq.lte('created_at', end.toISOString());
      if (selectedUser) nq = nq.eq('user_id', selectedUser);

      const { data: recNotes } = await nq.limit(5000);
      const leadIds = Array.from(new Set((recNotes || []).map((n: any) => n.lead_id).filter(Boolean)));

      let leadRows: any[] = [];
      if (leadIds.length) {
        const { data } = await supabase
          .from('leads')
          .select('id, name, company, status, qualified_at, lead_type, building_type')
          .in('id', leadIds);
        leadRows = data || [];
      }
      const leadById: Record<string, any> = {};
      leadRows.forEach((l) => (leadById[l.id] = l));

      const missedMap = new Map<string, MissedLead>();
      (recNotes || []).forEach((n: any) => {
        const lead = leadById[n.lead_id];
        if (!lead) return;
        const completed = !!lead.qualified_at || COMPLETED_STATUSES.includes((lead.status || '').toLowerCase());
        if (completed) return;
        if (segment !== 'all' && effectiveSegment(lead) !== segment) return;

        let m = missedMap.get(n.lead_id);
        if (!m) {
          m = {
            leadId: n.lead_id,
            name: lead.name,
            company: lead.company,
            status: lead.status,
            leadType: lead.lead_type,
            repIds: [],
            receptiveCount: 0,
            lastAt: n.created_at,
          };
          missedMap.set(n.lead_id, m);
        }
        m.receptiveCount++;
        if (n.user_id && !m.repIds.includes(n.user_id)) m.repIds.push(n.user_id);
        if (n.created_at > m.lastAt) m.lastAt = n.created_at;
      });

      const missedList = Array.from(missedMap.values()).sort(
        (a, b) => b.receptiveCount - a.receptiveCount || (b.lastAt > a.lastAt ? 1 : -1)
      );

      setTopics(aggregated);
      setUserMap(names);
      setMissed(missedList);
      setTotals({ mentions: (rows || []).length, objections });
    } catch (e: any) {
      console.error('Granularity fetch failed:', e);
    } finally {
      setLoading(false);
      setInitialLoaded(true);
    }
  };

  const packed = useMemo(() => {
    const top = topics.slice(0, 50);
    if (!top.length) return [] as any[];
    const root: any = hierarchy({ children: top } as any).sum((d: any) => d.count || 0);
    const layout: any = pack().size([CANVAS_W, CANVAS_H]).padding(6)(root);
    return layout.leaves() as any[];
  }, [topics]);

  const selectedAgg = useMemo(
    () => topics.find((t) => t.topic === selectedTopic) || null,
    [topics, selectedTopic]
  );

  // Resolve lead names for the open topic so the drill-down lists names, not IDs.
  useEffect(() => {
    if (!selectedAgg || selectedAgg.leads.size === 0) return;
    let cancelled = false;
    (async () => {
      const ids = Array.from(selectedAgg.leads);
      const resolved: Record<string, string> = {};
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase
          .from('leads')
          .select('id, name, company')
          .in('id', ids.slice(i, i + 200));
        (data || []).forEach((l: any) => {
          const label = (l.company || l.name || '').trim();
          if (label) resolved[l.id] = label;
        });
      }
      if (!cancelled) setLeadNames((prev) => ({ ...prev, ...resolved }));
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedAgg]);

  const selectedReps = useMemo(() => {
    if (!selectedAgg) return [];
    const entries = Object.entries(selectedAgg.reps).map(([id, count]) => ({
      id,
      name: userMap[id] || 'Unknown',
      count,
    }));
    return entries.sort((a, b) => b.count - a.count);
  }, [selectedAgg, userMap]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return userList.slice(0, 8);
    return userList.filter((u) => u.name.toLowerCase().includes(q)).slice(0, 8);
  }, [userQuery, userList]);

  const pickUser = (u: { id: string; name: string; role: string | null }) => {
    setSelectedUser(u.id);
    setUserQuery(u.name);
    setShowSuggestions(false);
  };

  const clearUser = () => {
    setSelectedUser(null);
    setUserQuery('');
    setShowSuggestions(false);
  };

  const timeframeLabel =
    timeframe === 'this_month'
      ? 'This Month'
      : timeframe === 'last_month'
      ? 'Last Month'
      : timeframe === 'last_3_months'
      ? 'Last 3 Months'
      : timeframe === 'this_year'
      ? 'This Year'
      : 'All Time';

  if (loading && !initialLoaded) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="text-lg font-bold text-gray-900">Conversation Granularity</h2>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={userQuery}
              onChange={(e) => {
                setUserQuery(e.target.value);
                setSelectedUser(null);
                setShowSuggestions(true);
              }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 120)}
              placeholder="Filter by user..."
              className="w-56 border border-gray-300 rounded-lg pl-8 pr-8 py-1.5 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
            {userQuery && (
              <button
                onClick={clearUser}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                aria-label="Clear user filter"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            {showSuggestions && filteredUsers.length > 0 && (
              <div className="absolute z-50 mt-1 w-64 bg-white border border-gray-200 rounded-lg shadow-lg max-h-72 overflow-y-auto">
                {filteredUsers.map((u) => (
                  <button
                    key={u.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickUser(u);
                    }}
                    className={`w-full text-left px-3 py-2 text-sm hover:bg-blue-50 flex items-center justify-between gap-2 ${
                      selectedUser === u.id ? 'bg-blue-50' : ''
                    }`}
                  >
                    <span className="font-medium text-gray-800 truncate">{u.name}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 shrink-0">
                      {formatRole(u.role)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex rounded-lg border border-gray-300 overflow-hidden">
            {(['all', 'residential', 'commercial'] as Segment[]).map((s) => (
              <button
                key={s}
                onClick={() => setSegment(s)}
                className={`px-3 py-1.5 text-sm capitalize transition-colors ${
                  segment === s ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'
                }`}
              >
                {s === 'all' ? 'All' : s}
              </button>
            ))}
          </div>
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">All Time</option>
            <option value="this_month">This Month</option>
            <option value="last_month">Last Month</option>
            <option value="last_3_months">Last 3 Months</option>
            <option value="this_year">This Year</option>
          </select>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col">
          <div className="flex items-center gap-2 mb-2 text-gray-500">
            <Layers className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wider">Topics Tracked</span>
          </div>
          <span className="text-2xl font-bold text-gray-900">{topics.length}</span>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col">
          <div className="flex items-center gap-2 mb-2 text-blue-600">
            <MessagesSquare className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wider">Mentions</span>
          </div>
          <span className="text-2xl font-bold text-gray-900">{totals.mentions}</span>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col">
          <div className="flex items-center gap-2 mb-2 text-amber-600">
            <AlertTriangle className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wider">Objections</span>
          </div>
          <span className="text-2xl font-bold text-gray-900">{totals.objections}</span>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col">
          <div className="flex items-center gap-2 mb-2 text-red-600">
            <TrendingDown className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wider">Missed Opps</span>
          </div>
          <span className="text-2xl font-bold text-gray-900">{missed.length}</span>
        </div>
      </div>

      {/* Bubble cloud */}
      <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">
            What Customers Are Saying
          </h3>
          <span className="text-xs text-gray-400">Bubble size = how often the phrase comes up · click to drill in</span>
        </div>
        {packed.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-500 italic">
            No analysed conversations yet. Run the insights extractor to populate this view.
          </div>
        ) : (
          <svg viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`} className="w-full h-auto">
            {packed.map((n: any) => {
              const color = CATEGORY_COLORS[n.data.category] || CATEGORY_COLORS.Other;
              const r = n.r;
              const fs = Math.min(15, Math.max(9, r * 0.26));
              const showTopic = r >= 32;
              const maxChars = Math.max(4, Math.floor((r * 1.7) / (fs * 0.55)));
              const label = n.data.topic.length > maxChars ? n.data.topic.slice(0, maxChars - 1) + '…' : n.data.topic;
              return (
                <g
                  key={n.data.topic}
                  transform={`translate(${n.x},${n.y})`}
                  className="cursor-pointer"
                  onClick={() => setSelectedTopic(n.data.topic)}
                >
                  <circle r={r} fill={color} fillOpacity={0.88} stroke="#ffffff" strokeWidth={1.5} />
                  <title>{`${n.data.topic}: ${n.data.count}`}</title>
                  {showTopic && (
                    <>
                      <text textAnchor="middle" y={-2} fontSize={fs} fontWeight={700} fill="#ffffff">
                        {label}
                      </text>
                      <text textAnchor="middle" y={fs + 2} fontSize={fs * 0.8} fontWeight={600} fill="#ffffff" fillOpacity={0.9}>
                        {n.data.count}
                      </text>
                    </>
                  )}
                  {!showTopic && r >= 18 && (
                    <text textAnchor="middle" y={fs * 0.35} fontSize={fs} fontWeight={700} fill="#ffffff">
                      {n.data.count}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
        {/* Legend */}
        <div className="flex flex-wrap gap-x-4 gap-y-2 mt-4 pt-4 border-t border-gray-100">
          {Object.entries(CATEGORY_COLORS).map(([cat, color]) => (
            <div key={cat} className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
              <span className="text-xs text-gray-600">{cat}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Missed opportunities */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-gray-200">
          <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">
            Leads That Had Potential But Were Not Converted
          </h3>
          <p className="text-xs text-gray-500 mt-1">
            Customers who showed genuine interest but the lead was never qualified or sold.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50">
                <th className="px-6 py-3 text-[10px] font-black text-gray-500 uppercase tracking-widest">Lead</th>
                <th className="px-6 py-3 text-[10px] font-black text-gray-500 uppercase tracking-widest">Type</th>
                <th className="px-6 py-3 text-[10px] font-black text-gray-500 uppercase tracking-widest">Rep(s)</th>
                <th className="px-6 py-3 text-[10px] font-black text-gray-500 uppercase tracking-widest text-center">Receptive Notes</th>
                <th className="px-6 py-3 text-[10px] font-black text-gray-500 uppercase tracking-widest">Last Contact</th>
                <th className="px-6 py-3 text-[10px] font-black text-gray-500 uppercase tracking-widest text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {missed.length > 0 ? (
                missed.slice(0, 100).map((m) => (
                  <tr key={m.leadId} className="hover:bg-gray-50 transition-colors">
                    <td className="px-6 py-3">
                      <div className="font-bold text-gray-900 text-sm">{m.company || m.name || `Lead #${m.leadId.slice(0, 8)}`}</div>
                      {m.company && m.name && <div className="text-xs text-gray-500">{m.name}</div>}
                    </td>
                    <td className="px-6 py-3 text-sm text-gray-600 capitalize">{m.leadType || '—'}</td>
                    <td className="px-6 py-3 text-sm text-gray-600">
                      {m.repIds.map((id) => userMap[id] || 'Unknown').join(', ') || '—'}
                    </td>
                    <td className="px-6 py-3 text-sm text-center font-bold text-amber-600">{m.receptiveCount}</td>
                    <td className="px-6 py-3 text-sm text-gray-600">
                      {m.lastAt ? format(new Date(m.lastAt), 'MMM d, yyyy') : '—'}
                    </td>
                    <td className="px-6 py-3 text-right">
                      <Link
                        href={`/sales-crm/lead-v2?id=${m.leadId}`}
                        className="inline-flex items-center px-3 py-1.5 bg-blue-50 text-blue-600 text-xs font-bold rounded-lg hover:bg-blue-100 transition-colors"
                      >
                        View Lead
                      </Link>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-gray-500 italic text-sm">
                    No missed opportunities found for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Topic drill-down modal */}
      {selectedAgg && (
        <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-sm flex items-center justify-center z-[100] p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-4 border-b border-gray-200 flex justify-between items-center bg-gray-50">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: CATEGORY_COLORS[selectedAgg.category] || CATEGORY_COLORS.Other }}
                  />
                  <h3 className="text-lg font-bold text-gray-900">{selectedAgg.topic}</h3>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  {selectedAgg.count} mentions · {selectedAgg.objectionCount} objections · {selectedAgg.leads.size} leads · {timeframeLabel}
                </p>
              </div>
              <button
                onClick={() => setSelectedTopic(null)}
                className="text-gray-400 hover:text-gray-600 bg-white p-1 rounded-md shadow-sm border border-gray-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-6 space-y-6">
              {/* Rep breakdown */}
              <div>
                <h4 className="text-xs font-black text-gray-500 uppercase tracking-widest mb-3">Which Reps Hear This</h4>
                <div className="space-y-2">
                  {selectedReps.map((rep) => (
                    <div key={rep.id} className="flex items-center gap-3">
                      <span className="w-32 text-sm font-medium text-gray-700 truncate">{rep.name}</span>
                      <div className="flex-1 bg-gray-100 rounded-full h-2.5 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.round((rep.count / selectedAgg.count) * 100)}%`,
                            backgroundColor: CATEGORY_COLORS[selectedAgg.category] || CATEGORY_COLORS.Other,
                          }}
                        />
                      </div>
                      <span className="w-10 text-right text-sm font-bold text-gray-900">{rep.count}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Phrases */}
              {selectedAgg.phrases.length > 0 && (
                <div>
                  <h4 className="text-xs font-black text-gray-500 uppercase tracking-widest mb-3">How It Came Up</h4>
                  <ul className="space-y-1.5">
                    {Array.from(new Set(selectedAgg.phrases)).map((p, i) => (
                      <li key={i} className="text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2 border border-gray-100">
                        &ldquo;{p}&rdquo;
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Leads */}
              <div>
                <h4 className="text-xs font-black text-gray-500 uppercase tracking-widest mb-3">
                  Leads ({selectedAgg.leads.size})
                </h4>
                <div className="flex flex-wrap gap-2">
                  {Array.from(selectedAgg.leads)
                    .slice(0, 60)
                    .map((leadId) => (
                      <Link
                        key={leadId}
                        href={`/sales-crm/lead-v2?id=${leadId}`}
                        className="inline-flex items-center px-2.5 py-1 bg-blue-50 text-blue-600 text-xs font-medium rounded-md hover:bg-blue-100 transition-colors"
                      >
                        {leadNames[leadId] || `Lead #${leadId.slice(0, 8)}`}
                      </Link>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
