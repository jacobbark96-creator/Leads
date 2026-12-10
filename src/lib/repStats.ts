// Normalises the published Google Sheets CSVs (both the "Summary" tab and the
// one-row-per-rep-per-day "Daily Rep Stats" tab) into typed per-rep metrics.
//
// Column names are matched fuzzily, and unknown layouts fall back to guessing
// the rep-name column, so the Reps tab keeps working if a column is renamed,
// reordered or added in the spreadsheet.

export type MetricKey = 'dials' | 'qualified' | 'sold' | 'sat' | 'refunded';

export const METRICS: { key: MetricKey; label: string }[] = [
  { key: 'dials', label: 'Dials' },
  { key: 'qualified', label: 'Qualified' },
  { key: 'sold', label: 'Sold' },
  { key: 'sat', label: 'Sats' },
  { key: 'refunded', label: 'Refunded' },
];

export interface RepRow {
  user: string;
  /** YYYY-MM-DD, or null for an all-time Summary row that has no date. */
  date: string | null;
  dials: number;
  qualified: number;
  sold: number;
  sat: number;
  refunded: number;
  /** Total talk time in seconds, used to weight the average call length. */
  callSeconds: number;
}

export interface RepTotals {
  user: string;
  dials: number;
  qualified: number;
  sold: number;
  sat: number;
  refunded: number;
  avgCallSeconds: number;
  /** Number of daily rows that fed this total. */
  days: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

function toNumber(value: string | undefined): number {
  if (!value) return 0;
  const cleaned = value.replace(/[^0-9.\-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

// "0m 26s" / "26s" / "1:05" / "26" -> seconds.
function parseDuration(value: string | undefined): number {
  if (!value) return 0;
  const minutes = value.match(/(\d+)\s*m(?:in)?\s*(\d+)?\s*s/i);
  if (minutes) return Number(minutes[1]) * 60 + Number(minutes[2] || 0);
  const colon = value.match(/^(\d+):(\d{1,2})$/);
  if (colon) return Number(colon[1]) * 60 + Number(colon[2]);
  const seconds = value.match(/(\d+(?:\.\d+)?)\s*s(?:ec)?/i);
  if (seconds) return Math.round(Number(seconds[1]));
  return toNumber(value);
}

function normaliseDate(raw: string | undefined): string | null {
  const value = (raw || '').trim();
  if (!value) return null;
  // ISO / YYYY-MM-DD / YYYY/MM/DD
  let match = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) return `${match[1]}-${pad(Number(match[2]))}-${pad(Number(match[3]))}`;
  // UK DD/MM/YYYY
  match = value.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (match) return `${match[3]}-${pad(Number(match[2]))}-${pad(Number(match[1]))}`;
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
  }
  return null;
}

function findColumn(headers: string[], patterns: RegExp[], used: Set<number>): number {
  for (const pattern of patterns) {
    for (let i = 0; i < headers.length; i++) {
      if (used.has(i)) continue;
      if (pattern.test(headers[i].trim())) return i;
    }
  }
  return -1;
}

// When nothing looks like a name column, pick the first column that is mostly
// free text rather than numbers.
function guessNameColumn(headers: string[], rows: string[][]): number {
  for (let i = 0; i < headers.length; i++) {
    let text = 0;
    let total = 0;
    for (const row of rows) {
      const value = (row[i] ?? '').trim();
      if (!value) continue;
      total++;
      if (Number.isNaN(Number(value.replace(/[£$,%\s]/g, '')))) text++;
    }
    if (total > 0 && text / total >= 0.6) return i;
  }
  return -1;
}

export function parseRepRows(headers: string[], rows: string[][]): RepRow[] {
  if (!headers.length || !rows.length) return [];

  const used = new Set<number>();
  const claim = (index: number) => {
    if (index >= 0) used.add(index);
    return index;
  };

  const dateCol = claim(findColumn(headers, [/^date/i, /date/i], used));
  let userCol = findColumn(headers, [/^user/i, /^rep/i, /^agent/i, /name/i, /rep/i], used);
  if (userCol < 0) userCol = guessNameColumn(headers, rows);
  claim(userCol);
  // Resolve the call-time column before "dials" so a generic "calls" regex
  // can't swallow it.
  const avgCol = claim(findColumn(headers, [/avg.*call/i, /call.*time/i, /avg.*time/i], used));
  const dialsCol = claim(findColumn(headers, [/dial/i, /calls?/i], used));
  const qualifiedCol = claim(findColumn(headers, [/qualif/i], used));
  const soldCol = claim(findColumn(headers, [/sold/i, /sales?/i], used));
  const satCol = claim(findColumn(headers, [/\bsats?\b/i, /survey/i], used));
  const refundedCol = claim(findColumn(headers, [/refund/i], used));

  const parsed: RepRow[] = [];
  for (const row of rows) {
    const user = (userCol >= 0 ? row[userCol] : '').trim();
    if (!user) continue;
    const dials = dialsCol >= 0 ? toNumber(row[dialsCol]) : 0;
    const avgSeconds = avgCol >= 0 ? parseDuration(row[avgCol]) : 0;
    parsed.push({
      user,
      date: dateCol >= 0 ? normaliseDate(row[dateCol]) : null,
      dials,
      qualified: qualifiedCol >= 0 ? toNumber(row[qualifiedCol]) : 0,
      sold: soldCol >= 0 ? toNumber(row[soldCol]) : 0,
      sat: satCol >= 0 ? toNumber(row[satCol]) : 0,
      refunded: refundedCol >= 0 ? toNumber(row[refundedCol]) : 0,
      callSeconds: avgSeconds * dials,
    });
  }
  return parsed;
}

interface Accumulator extends Omit<RepTotals, 'avgCallSeconds'> {
  seconds: number;
}

export function aggregateByUser(rows: RepRow[]): RepTotals[] {
  const map = new Map<string, Accumulator>();
  for (const row of rows) {
    const current: Accumulator = map.get(row.user) ?? {
      user: row.user,
      dials: 0,
      qualified: 0,
      sold: 0,
      sat: 0,
      refunded: 0,
      days: 0,
      seconds: 0,
    };
    current.dials += row.dials;
    current.qualified += row.qualified;
    current.sold += row.sold;
    current.sat += row.sat;
    current.refunded += row.refunded;
    current.seconds += row.callSeconds;
    current.days += 1;
    map.set(row.user, current);
  }

  return Array.from(map.values()).map(t => ({
    user: t.user,
    dials: t.dials,
    qualified: t.qualified,
    sold: t.sold,
    sat: t.sat,
    refunded: t.refunded,
    days: t.days,
    avgCallSeconds: t.dials ? Math.round(t.seconds / t.dials) : 0,
  }));
}

export function ukToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function shiftDay(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + delta);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function monthKey(ymd: string): string {
  return ymd.slice(0, 7);
}

export function previousMonthKey(ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 2, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

export function formatSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function formatDay(ymd: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
}

export function metricLabel(key: MetricKey): string {
  return METRICS.find(m => m.key === key)?.label ?? key;
}
