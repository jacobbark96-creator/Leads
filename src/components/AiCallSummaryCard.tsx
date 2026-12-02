import { Sparkles } from 'lucide-react';

interface AiCallSummaryCardProps {
  summary: string;
  createdAt?: string;
}

const timestampFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

// Deliberately NOT a chat bubble — no avatar, no author, no bubble tail. It reads
// as a subtle, system-generated note so it's visually distinct from people's
// messages in the team notes.
export default function AiCallSummaryCard({ summary, createdAt }: AiCallSummaryCardProps) {
  let when = '';
  if (createdAt) {
    const date = new Date(createdAt);
    if (!Number.isNaN(date.getTime())) when = timestampFormatter.format(date);
  }

  return (
    <div className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
      <div className="flex items-center gap-2 mb-1">
        <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          AI Call Summary
        </span>
        {when && <span className="ml-auto text-[11px] text-slate-400">{when}</span>}
      </div>
      <p className="text-sm text-slate-700 whitespace-pre-wrap">{summary}</p>
    </div>
  );
}
