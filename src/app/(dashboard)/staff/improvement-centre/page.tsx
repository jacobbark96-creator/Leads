"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '@/store/authStore';
import { supabase } from '@/lib/supabase';
import { StaffSidebar } from '../components/StaffSidebar';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  Headphones,
  GraduationCap,
  Calendar,
  X,
  Play,
  Pause,
  Sparkles,
  RefreshCw,
  Clock,
  Phone,
  Loader2,
  ChevronRight,
} from 'lucide-react';

type Tab = 'listen' | 'coach';

interface CallNote {
  id: string;
  lead_id: string | null;
  created_at: string;
  content: string | null;
  recording_url: string | null;
  ai_summary: string | null;
  ai_summary_status: string | null;
  coaching_summary: string | null;
  coaching_status: string | null;
}

interface RepOption {
  id: string;
  name: string;
  role: string;
}

const REP_ROLES = ['rep', 'representative', 'Residential Rep', 'Residential Sales', 'Commercial Sales', 'sales'];

function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function todayStr(): string {
  return toDateInput(new Date());
}

function minDateStr(): string {
  const d = new Date();
  d.setDate(d.getDate() - 30);
  return toDateInput(d);
}

function parseDuration(content: string | null): string | null {
  if (!content) return null;
  const match = content.match(/(\d+)\s*seconds?/i);
  if (!match) return null;
  const total = parseInt(match[1], 10);
  if (Number.isNaN(total)) return null;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatClock(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* -------------------------------------------------------------------------- */
/* Audio player                                                               */
/* -------------------------------------------------------------------------- */

function CallAudioPlayer({ src }: { src: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [buffering, setBuffering] = useState(true);

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play();
    else a.pause();
  };

  const seek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const a = audioRef.current;
    if (!a) return;
    const t = Number(e.target.value);
    a.currentTime = t;
    setCurrent(t);
  };

  const cycleSpeed = () => {
    const a = audioRef.current;
    if (!a) return;
    const next = speed === 1 ? 1.25 : speed === 1.25 ? 1.5 : speed === 1.5 ? 2 : 1;
    a.playbackRate = next;
    setSpeed(next);
  };

  const progress = duration > 0 ? (current / duration) * 100 : 0;

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          setBuffering(false);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onWaiting={() => setBuffering(true)}
        onCanPlay={() => setBuffering(false)}
      />

      <div className="flex items-center gap-4">
        <button
          onClick={toggle}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg transition-colors hover:bg-blue-500"
        >
          {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-0.5" />}
        </button>

        <div className="flex-1 min-w-0">
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={current}
            onChange={seek}
            className="w-full accent-blue-500"
            style={{ background: `linear-gradient(to right, #3b82f6 ${progress}%, rgba(255,255,255,0.1) ${progress}%)` }}
          />
          <div className="mt-1 flex items-center justify-between text-[11px] font-medium text-gray-400">
            <span>{formatTime(current)}</span>
            {buffering && isPlaying ? (
              <span className="flex items-center gap-1 text-blue-400">
                <Loader2 className="h-3 w-3 animate-spin" /> loading
              </span>
            ) : null}
            <span>{duration > 0 ? formatTime(duration) : '--:--'}</span>
          </div>
        </div>

        <button
          onClick={cycleSpeed}
          className="shrink-0 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold text-gray-300 transition-colors hover:bg-white/10"
        >
          {speed}x
        </button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Listen tab                                                                 */
/* -------------------------------------------------------------------------- */

function ListenView({ activeUserId }: { activeUserId: string | null }) {
  const [dateStr, setDateStr] = useState<string>(todayStr());
  const [notes, setNotes] = useState<CallNote[]>([]);
  const [leadMeta, setLeadMeta] = useState<Record<string, { name: string; company: string }>>({});
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<CallNote | null>(null);

  const minDate = useMemo(minDateStr, []);

  useEffect(() => {
    if (!activeUserId) {
      setNotes([]);
      return;
    }
    let cancelled = false;

    (async () => {
      setLoading(true);
      const start = new Date(`${dateStr}T00:00:00`);
      const end = new Date(`${dateStr}T23:59:59.999`);

      const { data, error } = await supabase
        .from('lead_notes')
        .select('id, lead_id, created_at, content, recording_url, ai_summary, ai_summary_status, coaching_summary, coaching_status')
        .eq('user_id', activeUserId)
        .not('recording_url', 'is', null)
        .gte('created_at', start.toISOString())
        .lte('created_at', end.toISOString())
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Failed to load call recordings:', error);
        if (!cancelled) setLoading(false);
        return;
      }

      const rows = (data || []) as unknown as CallNote[];
      const ids = Array.from(new Set(rows.map((r) => r.lead_id).filter(Boolean))) as string[];
      const meta: Record<string, { name: string; company: string }> = {};
      if (ids.length) {
        const { data: leads } = await supabase.from('leads').select('id, name, company').in('id', ids);
        for (const l of (leads || []) as Array<{ id: string; name: string | null; company: string | null }>) {
          meta[l.id] = { name: l.name || '', company: l.company || '' };
        }
      }

      if (cancelled) return;
      setNotes(rows);
      setLeadMeta(meta);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [activeUserId, dateStr]);

  const label = (note: CallNote) => {
    const m = note.lead_id ? leadMeta[note.lead_id] : undefined;
    const title = m?.company || m?.name || 'Unknown lead';
    const subtitle = m?.company && m?.name ? m.name : '';
    return { title, subtitle };
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-white">Your call recordings</h2>
          <p className="text-xs font-medium text-gray-500">Listen back and review the coaching on each call.</p>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0a0f1c]/60 px-3 py-2">
          <Calendar className="h-4 w-4 text-blue-400" />
          <input
            type="date"
            value={dateStr}
            min={minDate}
            max={todayStr()}
            onChange={(e) => setDateStr(e.target.value || todayStr())}
            className="bg-transparent text-sm font-medium text-white outline-none [color-scheme:dark]"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20">
          <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
          <p className="text-xs font-medium text-gray-500">Loading recordings...</p>
        </div>
      ) : notes.length === 0 ? (
        <div className="rounded-2xl border border-white/5 bg-white/[0.02] py-20 text-center">
          <Phone className="mx-auto mb-3 h-8 w-8 text-gray-600" />
          <p className="text-sm font-bold text-gray-400">No call recordings for this day.</p>
          <p className="mt-1 text-xs text-gray-600">Pick another date from the last 30 days.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {notes.map((note) => {
            const { title, subtitle } = label(note);
            return (
              <button
                key={note.id}
                onClick={() => setSelected(note)}
                className="group flex w-full items-center justify-between gap-4 rounded-2xl border border-white/5 bg-white/[0.02] p-4 text-left transition-all hover:border-blue-500/30 hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/15">
                    <Headphones className="h-5 w-5 text-blue-400" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white group-hover:text-blue-400">{title}</p>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] font-medium text-gray-500">
                      {subtitle && <span className="truncate">{subtitle}</span>}
                      {subtitle && <span className="text-gray-700">•</span>}
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatClock(note.created_at)}
                      </span>
                      {parseDuration(note.content) && (
                        <>
                          <span className="text-gray-700">•</span>
                          <span>{parseDuration(note.content)}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-gray-600 transition-colors group-hover:text-blue-400" />
              </button>
            );
          })}
        </div>
      )}

      {/* Call detail modal */}
      <AnimatePresence>
        {selected && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelected(null)}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[85vh] w-full max-w-2xl overflow-y-auto custom-scrollbar rounded-2xl border border-white/10 bg-[#0a0f1c] shadow-2xl"
            >
              <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-white/5 bg-[#0a0f1c]/95 p-5 backdrop-blur-xl">
                <div>
                  <p className="text-base font-extrabold text-white">{label(selected).title}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-gray-500">
                    {label(selected).subtitle && `${label(selected).subtitle} • `}
                    {formatClock(selected.created_at)}
                    {parseDuration(selected.content) ? ` • ${parseDuration(selected.content)}` : ''}
                  </p>
                </div>
                <button
                  onClick={() => setSelected(null)}
                  className="rounded-lg p-1.5 text-gray-500 transition-colors hover:bg-white/5 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-5 p-5">
                {selected.recording_url && (
                  <CallAudioPlayer src={`/api/twilio/media?url=${encodeURIComponent(selected.recording_url)}`} />
                )}

                <section className="rounded-2xl border border-white/5 bg-white/[0.02] p-4">
                  <div className="mb-2 flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-indigo-400" />
                    <h3 className="text-xs font-black uppercase tracking-widest text-gray-400">AI Summary</h3>
                  </div>
                  {selected.ai_summary ? (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-300">{selected.ai_summary}</p>
                  ) : (
                    <p className="text-sm font-medium text-gray-500">
                      {selected.ai_summary_status === 'processing'
                        ? 'Summary is being generated...'
                        : 'No summary available for this call yet.'}
                    </p>
                  )}
                </section>

                <section className="rounded-2xl border border-emerald-500/10 bg-emerald-500/[0.04] p-4">
                  <div className="mb-2 flex items-center gap-2">
                    <GraduationCap className="h-4 w-4 text-emerald-400" />
                    <h3 className="text-xs font-black uppercase tracking-widest text-emerald-400/80">Coaching</h3>
                  </div>
                  {selected.coaching_summary ? (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-300">{selected.coaching_summary}</p>
                  ) : (
                    <p className="text-sm font-medium text-gray-500">
                      {selected.coaching_status === 'processing'
                        ? 'Coaching is being generated...'
                        : 'Coaching for this call is on its way.'}
                    </p>
                  )}
                </section>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Coach tab                                                                  */
/* -------------------------------------------------------------------------- */

function CoachView({ activeUserId }: { activeUserId: string | null }) {
  const [summary, setSummary] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (force = false) => {
      if (!activeUserId) return;
      setLoading(true);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch(
          `/api/coaching/rep-summary?userId=${activeUserId}&days=30${force ? '&force=1' : ''}`,
          { headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {} }
        );
        if (!res.ok) throw new Error('Failed to load coaching summary');
        const data = await res.json();
        setSummary(data.summary || null);
        setCount(data.callCount || 0);
        setGeneratedAt(data.generatedAt || null);
      } catch (err) {
        console.error(err);
        toast.error('Could not load the coaching summary');
      } finally {
        setLoading(false);
      }
    },
    [activeUserId]
  );

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-white">AI coaching summary</h2>
          <p className="text-xs font-medium text-gray-500">
            Based on the last 30 days of calls{count > 0 ? ` (${count} calls analysed)` : ''}.
          </p>
        </div>
        <button
          onClick={() => load(true)}
          disabled={loading}
          className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-gray-300 transition-colors hover:bg-white/10 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </button>
      </div>

      {loading && !summary ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/5 bg-white/[0.02] py-20">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-500" />
          <p className="text-xs font-medium text-gray-500">Reviewing your recent calls...</p>
        </div>
      ) : summary ? (
        <div className="rounded-2xl border border-emerald-500/10 bg-gradient-to-b from-emerald-500/[0.06] to-transparent p-6">
          <div className="mb-4 flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15">
              <GraduationCap className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Your coaching</p>
              {generatedAt && (
                <p className="text-[10px] font-medium text-gray-500">
                  Updated {new Date(generatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </p>
              )}
            </div>
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-300">{summary}</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-white/5 bg-white/[0.02] py-20 text-center">
          <GraduationCap className="mx-auto mb-3 h-8 w-8 text-gray-600" />
          <p className="text-sm font-bold text-gray-400">No coaching available yet.</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-gray-600">
            Once your calls have been recorded and analysed, your personalised coaching will appear here.
          </p>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export default function ImprovementCentrePage() {
  const { profile } = useAuthStore();
  const [tab, setTab] = useState<Tab>('listen');
  const [reps, setReps] = useState<RepOption[]>([]);
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const didInit = useRef(false);

  const isManager = profile?.role === 'admin' || profile?.role === 'super_admin';

  useEffect(() => {
    if (!profile || didInit.current) return;
    didInit.current = true;
    setActiveUserId(profile.id);

    if (!isManager) return;

    (async () => {
      const { data } = await supabase
        .from('users')
        .select('id, name, role')
        .in('role', REP_ROLES)
        .order('name');
      const list = (data || []) as RepOption[];
      const others = list.filter((r) => r.id !== profile.id);
      // Managers (admin / super admin) can listen back to their own calls too.
      const self: RepOption = { id: profile.id, name: `${profile.name} (you)`, role: profile.role || '' };
      setReps([self, ...others]);
      // Default to the manager's own recordings; they can switch to any rep.
      setActiveUserId(profile.id);
    })();
  }, [profile?.id, isManager]);

  if (!profile) return null;

  const activeRepName = reps.find((r) => r.id === activeUserId)?.name || (activeUserId === profile.id ? profile.name : '');

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#05050a]">
      <StaffSidebar profile={profile} />

      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Title bar */}
        <div className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-white/5 bg-[#0a0f1c]/70 px-4 backdrop-blur-xl md:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15">
              <Headphones className="h-5 w-5 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold tracking-tight text-white md:text-lg">Improvement Centre</h1>
              <p className="truncate text-[10px] font-medium text-gray-500">
                {isManager && activeRepName ? `Viewing ${activeRepName}` : 'Listen to your calls and get AI coaching'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {isManager && reps.length > 0 && (
              <select
                value={activeUserId || ''}
                onChange={(e) => setActiveUserId(e.target.value)}
                className="hidden rounded-xl border border-white/10 bg-[#0a0f1c] px-3 py-2 text-xs font-bold text-gray-200 outline-none focus:border-blue-500 sm:block"
              >
                {reps.map((rep) => (
                  <option key={rep.id} value={rep.id}>
                    {rep.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-1 rounded-full border border-white/10 bg-white/5 p-1">
              <button
                onClick={() => setTab('listen')}
                className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-bold transition-all ${
                  tab === 'listen' ? 'bg-blue-600 text-white shadow-lg' : 'text-gray-400 hover:text-white'
                }`}
              >
                <Headphones className="h-3.5 w-3.5" />
                Listen
              </button>
              <button
                onClick={() => setTab('coach')}
                className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-bold transition-all ${
                  tab === 'coach' ? 'bg-emerald-600 text-white shadow-lg' : 'text-gray-400 hover:text-white'
                }`}
              >
                <GraduationCap className="h-3.5 w-3.5" />
                Coach
              </button>
            </div>
          </div>
        </div>

        <main className="flex-1 overflow-y-auto custom-scrollbar">
          {tab === 'listen' ? <ListenView activeUserId={activeUserId} /> : <CoachView activeUserId={activeUserId} />}
        </main>
      </div>

      <style jsx global>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.02);
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.1);
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.2);
        }
      `}</style>
    </div>
  );
}
