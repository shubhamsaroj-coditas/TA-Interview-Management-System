import ExcelJS from 'exceljs';
import { DateTime } from 'luxon';
import type { Db } from '../db/database.js';
import { dateInZone, formatInZone, getTimezone, localDayRange, minutesBetween, dayRangeOfDate } from '../utils/time.js';

export const REPORT_KEYS = [
  'daily', 'weekly', 'monthly', 'attendance', 'no-show', 'walk-in', 'interviewer-wise', 'department-wise', 'round-wise',
  'waiting-time', 'interview-duration', 'visit-duration',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export interface ReportFilters {
  /** Local dates, inclusive (yyyy-MM-dd). Daily, weekly and monthly reports derive their range from `date`. */
  from?: string;
  to?: string;
  date?: string;
  departmentId?: number;
  interviewerId?: number;
  /** An interview status for interview reports, a visit status for attendance reports. */
  status?: string;
}

type Cell = string | number | null;
type Row = Record<string, Cell>;
interface Column { key: string; label: string }
export interface ReportResult {
  key: ReportKey;
  title: string;
  timezone: string;
  from: string;
  to: string;
  columns: Column[];
  rows: Row[];
  summary: Array<{ label: string; value: string | number }>;
  chart: { title: string; labels: string[]; values: number[]; unit: string } | null;
  /** How the numbers are calculated, shown on the page. */
  rule: string | null;
}

export const INTERVIEW_STATUSES = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW'];
export const VISIT_STATUSES = ['EXPECTED', 'ARRIVED', 'WAITING', 'IN_PROGRESS', 'COMPLETED', 'CHECKED_OUT', 'NO_SHOW', 'CANCELLED'];

const TITLES: Record<ReportKey, string> = {
  daily: 'Daily Interview Report', weekly: 'Weekly Interview Report', monthly: 'Monthly Interview Report',
  attendance: 'Candidate Attendance Report', 'no-show': 'No-Show Candidate Report', 'walk-in': 'Walk-In Candidate Report',
  'interviewer-wise': 'Interviewer-Wise Report', 'department-wise': 'Department-Wise Report', 'round-wise': 'Interview Round-Wise Report',
  'waiting-time': 'Average Candidate Waiting Time', 'interview-duration': 'Average Interview Duration', 'visit-duration': 'Total Candidate Visit Duration',
};
const label = (s: string | null): string => (s ? s.split('_').map((w) => w[0] + w.slice(1).toLowerCase()).join(' ') : '');
const avg = (xs: number[]): number => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
const hm = (m: number): string => `${Math.floor(m / 60)}h ${Math.round(m % 60)}m`;

/** The local-date range a report covers. Daily, weekly (Monday to Sunday) and monthly derive it from one date. */
function rangeFor(key: ReportKey, f: ReportFilters, tz: string): { from: string; to: string } {
  const today = DateTime.now().setZone(tz).toFormat('yyyy-LL-dd');
  if (key === 'daily' || key === 'weekly' || key === 'monthly') {
    const d = DateTime.fromISO(f.date ?? today, { zone: tz });
    if (key === 'daily') return { from: d.toFormat('yyyy-LL-dd'), to: d.toFormat('yyyy-LL-dd') };
    if (key === 'weekly') return { from: d.startOf('week').toFormat('yyyy-LL-dd'), to: d.endOf('week').toFormat('yyyy-LL-dd') };
    return { from: d.startOf('month').toFormat('yyyy-LL-dd'), to: d.endOf('month').toFormat('yyyy-LL-dd') };
  }
  const to = f.to ?? today;
  const from = f.from ?? DateTime.fromISO(to, { zone: tz }).minus({ days: 29 }).toFormat('yyyy-LL-dd');
  return { from, to };
}

interface IvRow {
  id: number; status: string; round: string; start: string | null; actualStart: string | null; actualEnd: string | null; walkIn: number;
  candidateId: number; candidate: string; code: string; interviewer: string | null; interviewerId: number | null; department: string | null; mode: string | null;
}
interface VisitRow {
  id: number; date: string; entry: string | null; exit: string | null; status: string; walkIn: number;
  candidateId: number; candidate: string; code: string; department: string | null; departmentId: number | null;
}

function loadInterviews(db: Db, tz: string, from: string, to: string, f: ReportFilters): IvRow[] {
  const startUtc = dayRangeOfDate(tz, from).startUtc;
  const endUtc = dayRangeOfDate(tz, to).endUtc;
  const where = ['i.scheduled_start >= ?', 'i.scheduled_start < ?'];
  const params: unknown[] = [startUtc, endUtc];
  if (f.departmentId) { where.push('c.department_id = ?'); params.push(f.departmentId); }
  if (f.interviewerId) {
    where.push('(i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members pm WHERE pm.interview_id = i.id AND pm.interviewer_id = ?))');
    params.push(f.interviewerId, f.interviewerId);
  }
  if (f.status && INTERVIEW_STATUSES.includes(f.status)) { where.push('i.status = ?'); params.push(f.status); }
  return db.prepare(
    `SELECT i.id, i.status, i.round_name AS round, i.scheduled_start AS start, i.actual_start AS actualStart, i.actual_end AS actualEnd, i.is_walk_in AS walkIn,
            i.candidate_id AS candidateId, c.full_name AS candidate, c.candidate_code AS code, iv.name AS interviewer, i.interviewer_id AS interviewerId,
            d.name AS department, i.mode
     FROM interviews i JOIN candidates c ON c.id = i.candidate_id LEFT JOIN interviewers iv ON iv.id = i.interviewer_id LEFT JOIN departments d ON d.id = c.department_id
     WHERE ${where.join(' AND ')} ORDER BY i.scheduled_start, i.id`,
  ).all(...params) as IvRow[];
}

function loadVisits(db: Db, from: string, to: string, f: ReportFilters, tz: string): VisitRow[] {
  const where = ['a.visit_date >= ?', 'a.visit_date <= ?'];
  const params: unknown[] = [from, to];
  if (f.departmentId) { where.push('c.department_id = ?'); params.push(f.departmentId); }
  if (f.status && VISIT_STATUSES.includes(f.status)) { where.push('a.visit_status = ?'); params.push(f.status); }
  if (f.interviewerId) {
    // Visits of candidates this interviewer saw on that visit day (local date).
    where.push(`EXISTS (SELECT 1 FROM interviews i WHERE i.candidate_id = a.candidate_id AND (i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members pm WHERE pm.interview_id = i.id AND pm.interviewer_id = ?)) AND i.scheduled_start >= ? AND i.scheduled_start < ?)`);
    params.push(f.interviewerId, f.interviewerId, dayRangeOfDate(tz, from).startUtc, dayRangeOfDate(tz, to).endUtc);
  }
  return db.prepare(
    `SELECT a.id, a.visit_date AS date, a.entry_time AS entry, a.exit_time AS exit, a.visit_status AS status, a.is_walk_in AS walkIn,
            a.candidate_id AS candidateId, c.full_name AS candidate, c.candidate_code AS code, d.name AS department, c.department_id AS departmentId
     FROM candidate_attendance a JOIN candidates c ON c.id = a.candidate_id LEFT JOIN departments d ON d.id = c.department_id
     WHERE ${where.join(' AND ')} ORDER BY a.visit_date, a.entry_time IS NULL, a.entry_time, a.id`,
  ).all(...params) as VisitRow[];
}

const buckets = (values: number[], edges: number[], unit: string) => {
  const labels = edges.map((e, i) => (i === edges.length - 1 ? `${e}+ ${unit}` : `${e}–${edges[i + 1]} ${unit}`));
  const counts = edges.map(() => 0);
  for (const v of values) {
    let idx = 0;
    edges.forEach((e, i) => { if (v >= e) idx = i; });
    counts[idx]++;
  }
  return { labels, values: counts };
};

const countBy = (items: string[]) => {
  const m = new Map<string, number>();
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
  return m;
};

export function buildReport(db: Db, key: ReportKey, f: ReportFilters): ReportResult {
  const tz = getTimezone(db);
  const { from, to } = rangeFor(key, f, tz);
  const base = { key, title: TITLES[key], timezone: tz, from, to };
  const t = (iso: string | null) => formatInZone(iso, tz, 'HH:mm');
  const dt = (iso: string | null) => formatInZone(iso, tz, 'yyyy-LL-dd HH:mm');
  const dayOf = (iso: string | null) => (iso ? dateInZone(iso, tz) : '');

  if (key === 'daily' || key === 'no-show' || key === 'weekly' || key === 'monthly') {
    let ivs = loadInterviews(db, tz, from, to, f);
    if (key === 'no-show') ivs = ivs.filter((i) => i.status === 'NO_SHOW');
    const byStatus = countBy(ivs.map((i) => i.status));
    const summary = [
      { label: 'Total interviews', value: ivs.length },
      { label: 'Completed', value: byStatus.get('COMPLETED') ?? 0 },
      { label: 'Cancelled', value: byStatus.get('CANCELLED') ?? 0 },
      { label: 'No-shows', value: byStatus.get('NO_SHOW') ?? 0 },
    ];
    if (key === 'weekly' || key === 'monthly') {
      const days: string[] = [];
      for (let d = DateTime.fromISO(from, { zone: tz }); d.toFormat('yyyy-LL-dd') <= to; d = d.plus({ days: 1 })) days.push(d.toFormat('yyyy-LL-dd'));
      const rows: Row[] = days.map((day) => {
        const of = ivs.filter((i) => dayOf(i.start) === day);
        const c = (s: string) => of.filter((i) => i.status === s).length;
        return { date: day, total: of.length, completed: c('COMPLETED'), scheduled: c('SCHEDULED') + c('IN_PROGRESS'), cancelled: c('CANCELLED'), noShow: c('NO_SHOW') };
      });
      return {
        ...base, summary, rule: null,
        columns: [{ key: 'date', label: 'Date' }, { key: 'total', label: 'Total' }, { key: 'completed', label: 'Completed' }, { key: 'scheduled', label: 'Scheduled / in progress' }, { key: 'cancelled', label: 'Cancelled' }, { key: 'noShow', label: 'No-show' }],
        rows, chart: { title: 'Interviews per day', labels: rows.map((r) => String(r['date']).slice(5)), values: rows.map((r) => Number(r['total'])), unit: 'interviews' },
      };
    }
    const rows: Row[] = ivs.map((i) => ({ date: dayOf(i.start), time: t(i.start), candidate: i.candidate, code: i.code, round: i.round, interviewer: i.interviewer ?? '', department: i.department ?? '', mode: label(i.mode), status: label(i.status) }));
    const m = key === 'no-show' ? countBy(ivs.map((i) => i.department ?? 'No department')) : byStatus;
    return {
      ...base, summary, rule: null,
      columns: [{ key: 'date', label: 'Date' }, { key: 'time', label: 'Time' }, { key: 'candidate', label: 'Candidate' }, { key: 'code', label: 'Candidate ID' }, { key: 'round', label: 'Round' }, { key: 'interviewer', label: 'Interviewer' }, { key: 'department', label: 'Department' }, { key: 'mode', label: 'Mode' }, { key: 'status', label: 'Status' }],
      rows,
      chart: { title: key === 'no-show' ? 'No-shows by department' : 'Interviews by status', labels: [...m.keys()].map(label), values: [...m.values()], unit: 'interviews' },
    };
  }

  if (key === 'attendance' || key === 'walk-in') {
    let visits = loadVisits(db, from, to, f, tz);
    if (key === 'walk-in') visits = visits.filter((v) => v.walkIn === 1);
    const rows: Row[] = visits.map((v) => ({ date: v.date, candidate: v.candidate, code: v.code, department: v.department ?? '', entry: t(v.entry), exit: t(v.exit), duration: minutesBetween(v.entry, v.exit), status: label(v.status), walkIn: v.walkIn ? 'Yes' : 'No' }));
    const byStatus = countBy(visits.map((v) => v.status));
    const summary = [
      { label: key === 'walk-in' ? 'Walk-in visits' : 'Visits', value: visits.length },
      { label: 'Checked in', value: visits.filter((v) => v.entry).length },
      { label: 'Checked out', value: visits.filter((v) => v.exit).length },
      { label: 'No-shows', value: byStatus.get('NO_SHOW') ?? 0 },
    ];
    return {
      ...base, summary, rule: null,
      columns: [{ key: 'date', label: 'Date' }, { key: 'candidate', label: 'Candidate' }, { key: 'code', label: 'Candidate ID' }, { key: 'department', label: 'Department' }, { key: 'entry', label: 'Entry' }, { key: 'exit', label: 'Exit' }, { key: 'duration', label: 'Visit duration (min)' }, { key: 'status', label: 'Visit status' }, { key: 'walkIn', label: 'Walk-in' }],
      rows,
      chart: { title: 'Visits by status', labels: [...byStatus.keys()].map(label), values: [...byStatus.values()], unit: 'visits' },
    };
  }

  if (key === 'interviewer-wise' || key === 'department-wise' || key === 'round-wise') {
    const ivs = loadInterviews(db, tz, from, to, f);
    const groupOf = (i: IvRow) => (key === 'interviewer-wise' ? i.interviewer ?? 'Unassigned' : key === 'department-wise' ? i.department ?? 'No department' : i.round);
    const groups = new Map<string, IvRow[]>();
    for (const i of ivs) groups.set(groupOf(i), [...(groups.get(groupOf(i)) ?? []), i]);
    const rows: Row[] = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([name, list]) => {
      const done = list.filter((i) => i.status === 'COMPLETED');
      const durs = done.map((i) => minutesBetween(i.actualStart, i.actualEnd)).filter((d): d is number => d !== null);
      return { name, total: list.length, completed: done.length, cancelled: list.filter((i) => i.status === 'CANCELLED').length, noShow: list.filter((i) => i.status === 'NO_SHOW').length, avgDuration: durs.length ? avg(durs) : null };
    });
    const heading = key === 'interviewer-wise' ? 'Interviewer' : key === 'department-wise' ? 'Department' : 'Round';
    return {
      ...base, rule: 'Average duration uses completed interviews that have both a start and an end time.',
      summary: [{ label: 'Total interviews', value: ivs.length }, { label: `${heading}s`, value: rows.length }, { label: 'Completed', value: ivs.filter((i) => i.status === 'COMPLETED').length }],
      columns: [{ key: 'name', label: heading }, { key: 'total', label: 'Total' }, { key: 'completed', label: 'Completed' }, { key: 'cancelled', label: 'Cancelled' }, { key: 'noShow', label: 'No-show' }, { key: 'avgDuration', label: 'Avg duration (min)' }],
      rows, chart: { title: `Interviews by ${heading.toLowerCase()}`, labels: rows.map((r) => String(r['name'])), values: rows.map((r) => Number(r['total'])), unit: 'interviews' },
    };
  }

  if (key === 'waiting-time') {
    const visits = loadVisits(db, from, to, f, tz);
    const ivs = db.prepare(`SELECT candidate_id AS candidateId, actual_start AS actualStart, scheduled_start AS start, round_name AS round FROM interviews WHERE actual_start IS NOT NULL`).all() as Array<{ candidateId: number; actualStart: string; round: string }>;
    const rows: Row[] = [];
    let incomplete = 0;
    for (const v of visits) {
      const first = ivs.filter((i) => i.candidateId === v.candidateId && dayOf(i.actualStart) === v.date).map((i) => i.actualStart).sort()[0] ?? null;
      const wait = v.entry && first ? minutesBetween(v.entry, first) : null;
      if (wait === null) { incomplete++; continue; }
      rows.push({ date: v.date, candidate: v.candidate, code: v.code, department: v.department ?? '', entry: t(v.entry), firstInterviewStart: t(first), waiting: wait });
    }
    const w = rows.map((r) => Number(r['waiting']));
    const b = buckets(w, [0, 15, 30, 60], 'min');
    return {
      ...base,
      rule: 'Waiting time is the minutes from check-in to the start of the candidate’s first interview that day. Visits with no check-in or no interview start yet are excluded from the average.',
      summary: [{ label: 'Average waiting (min)', value: avg(w) }, { label: 'Longest wait (min)', value: w.length ? Math.max(...w) : 0 }, { label: 'Visits counted', value: rows.length }, { label: 'Excluded (incomplete)', value: incomplete }],
      columns: [{ key: 'date', label: 'Date' }, { key: 'candidate', label: 'Candidate' }, { key: 'code', label: 'Candidate ID' }, { key: 'department', label: 'Department' }, { key: 'entry', label: 'Entry' }, { key: 'firstInterviewStart', label: 'First interview started' }, { key: 'waiting', label: 'Waiting (min)' }],
      rows, chart: { title: 'Waiting time distribution', ...b, unit: 'visits' },
    };
  }

  if (key === 'interview-duration') {
    const all = loadInterviews(db, tz, from, to, f).filter((i) => i.status === 'COMPLETED');
    const rows: Row[] = [];
    for (const i of all) {
      const d = minutesBetween(i.actualStart, i.actualEnd);
      if (d === null) continue;
      rows.push({ date: dayOf(i.start), candidate: i.candidate, code: i.code, round: i.round, interviewer: i.interviewer ?? '', started: t(i.actualStart), ended: t(i.actualEnd), duration: d });
    }
    const d = rows.map((r) => Number(r['duration']));
    return {
      ...base,
      rule: 'Only completed interviews with both an actual start and an actual end are counted. Others are excluded from the average.',
      summary: [{ label: 'Average duration (min)', value: avg(d) }, { label: 'Interviews counted', value: rows.length }, { label: 'Excluded (incomplete)', value: all.length - rows.length }],
      columns: [{ key: 'date', label: 'Date' }, { key: 'candidate', label: 'Candidate' }, { key: 'code', label: 'Candidate ID' }, { key: 'round', label: 'Round' }, { key: 'interviewer', label: 'Interviewer' }, { key: 'started', label: 'Started' }, { key: 'ended', label: 'Ended' }, { key: 'duration', label: 'Duration (min)' }],
      rows, chart: { title: 'Interview duration distribution', ...buckets(d, [0, 30, 60, 90], 'min'), unit: 'interviews' },
    };
  }

  // visit-duration
  const visits = loadVisits(db, from, to, f, tz);
  const rows: Row[] = [];
  for (const v of visits) {
    const d = minutesBetween(v.entry, v.exit);
    if (d === null) continue;
    rows.push({ date: v.date, candidate: v.candidate, code: v.code, department: v.department ?? '', entry: t(v.entry), exit: t(v.exit), duration: d });
  }
  const d = rows.map((r) => Number(r['duration']));
  return {
    ...base,
    rule: 'Visit duration is the minutes from check-in to check-out. Visits that are not checked out yet are excluded.',
    summary: [{ label: 'Total visit time', value: hm(sum(d)) }, { label: 'Average visit (min)', value: avg(d) }, { label: 'Visits counted', value: rows.length }, { label: 'Excluded (not checked out)', value: visits.length - rows.length }],
    columns: [{ key: 'date', label: 'Date' }, { key: 'candidate', label: 'Candidate' }, { key: 'code', label: 'Candidate ID' }, { key: 'department', label: 'Department' }, { key: 'entry', label: 'Entry' }, { key: 'exit', label: 'Exit' }, { key: 'duration', label: 'Visit duration (min)' }],
    rows, chart: { title: 'Visit duration distribution', ...buckets(d, [0, 60, 120, 240], 'min'), unit: 'visits' },
  };
}

/** A cell that starts with = + - or @ would be run as a formula by spreadsheet programs, so it is prefixed. */
const safe = (v: Cell): Cell => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function toCsv(r: ReportResult): string {
  const esc = (v: Cell) => {
    const s = v === null ? '' : String(safe(v));
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [r.columns.map((c) => esc(c.label)).join(',')];
  for (const row of r.rows) lines.push(r.columns.map((c) => esc(row[c.key] ?? null)).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

export async function toXlsx(r: ReportResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(r.title.slice(0, 31));
  ws.columns = r.columns.map((c) => ({ header: c.label, key: c.key, width: Math.max(12, c.label.length + 2) }));
  ws.getRow(1).font = { bold: true };
  for (const row of r.rows) ws.addRow(Object.fromEntries(r.columns.map((c) => [c.key, safe(row[c.key] ?? null)])));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
