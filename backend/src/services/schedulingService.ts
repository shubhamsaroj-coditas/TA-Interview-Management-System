import { DateTime } from 'luxon';
import type { Db } from '../db/database.js';
import { conflict, notFound, validationError, type FieldError } from '../errors/AppError.js';
import type { AuthUser } from '../security/auth.js';
import { interviewRescheduled, interviewScheduled } from './notificationService.js';
import { recordAudit } from '../utils/audit.js';
import { orderBy } from '../utils/pagination.js';
import { getTimezone } from '../utils/time.js';
import { scopeFor } from './dashboardService.js';

export interface ScheduleInput {
  candidateId: number;
  round: string;
  interviewerId: number;
  panelIds: number[];
  /** UTC ISO instant. */
  start: string;
  durationMin: number;
  mode: 'ONLINE' | 'OFFLINE';
  meetingLink?: string | null;
  room?: string | null;
  notes?: string | null;
}

const ACTIVE = `('SCHEDULED','IN_PROGRESS')`;
const addMinutes = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();
const fmt = (db: Db, iso: string) => DateTime.fromISO(iso, { zone: 'utc' }).setZone(getTimezone(db)).toFormat('dd LLL HH:mm');

interface Busy {
  id: number;
  round_name: string;
  scheduled_start: string;
  scheduled_end: string;
  candidate: string;
}

/** Interviews that overlap [start, end) and involve this interviewer as lead or panel member (back-to-back is fine). */
function busySlots(db: Db, interviewerId: number, start: string, end: string, excludeId?: number): Busy[] {
  return db
    .prepare(
      `SELECT i.id, i.round_name, i.scheduled_start, i.scheduled_end, c.full_name AS candidate
       FROM interviews i JOIN candidates c ON c.id = i.candidate_id
       WHERE i.status IN ${ACTIVE} AND i.id <> ? AND i.scheduled_start < ? AND i.scheduled_end > ?
         AND (i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members pm WHERE pm.interview_id = i.id AND pm.interviewer_id = ?))`,
    )
    .all(excludeId ?? 0, end, start, interviewerId, interviewerId) as Busy[];
}

/** Everything that cannot be expressed by the request schema: clock, existence, activity and conflicts. Throws 400 or 409. */
function check(db: Db, input: ScheduleInput, now: Date, excludeId?: number): void {
  const errors: FieldError[] = [];
  if (Date.parse(input.start) <= now.getTime()) errors.push({ field: 'start', message: 'Choose a date and time in the future' });

  const people = [input.interviewerId, ...input.panelIds];
  const names = new Map<number, { name: string; status: string }>();
  for (const id of people) {
    const row = db.prepare('SELECT name, status FROM interviewers WHERE id = ?').get(id) as { name: string; status: string } | undefined;
    if (!row) errors.push({ field: id === input.interviewerId ? 'interviewerId' : 'panelIds', message: 'Interviewer not found' });
    else {
      names.set(id, row);
      if (row.status !== 'ACTIVE') errors.push({ field: id === input.interviewerId ? 'interviewerId' : 'panelIds', message: `${row.name} is inactive and cannot be assigned` });
    }
  }
  if (errors.length) throw validationError(errors);

  const end = addMinutes(input.start, input.durationMin);
  const conflicts: FieldError[] = [];
  for (const id of people) {
    for (const b of busySlots(db, id, input.start, end, excludeId)) {
      conflicts.push({
        field: id === input.interviewerId ? 'interviewerId' : 'panelIds',
        message: `${names.get(id)!.name} is already booked ${fmt(db, b.scheduled_start)}–${fmt(db, b.scheduled_end).slice(-5)} (${b.round_name}, ${b.candidate})`,
      });
    }
  }
  // The candidate cannot be in two interviews at once either.
  const clash = db
    .prepare(`SELECT round_name, scheduled_start, scheduled_end FROM interviews WHERE candidate_id = ? AND status IN ${ACTIVE} AND id <> ? AND scheduled_start < ? AND scheduled_end > ?`)
    .all(input.candidateId, excludeId ?? 0, end, input.start) as Array<{ round_name: string; scheduled_start: string; scheduled_end: string }>;
  for (const c of clash) conflicts.push({ field: 'start', message: `The candidate already has ${c.round_name} at ${fmt(db, c.scheduled_start)}` });
  if (conflicts.length) throw conflict(conflicts.length === 1 ? conflicts[0].message : 'Scheduling conflict', conflicts);
}

function writePanel(db: Db, interviewId: number, panelIds: number[]): void {
  db.prepare('DELETE FROM interview_panel_members WHERE interview_id = ?').run(interviewId);
  for (const id of new Set(panelIds)) db.prepare('INSERT INTO interview_panel_members (interview_id, interviewer_id) VALUES (?, ?)').run(interviewId, id);
}

export function createInterview(db: Db, user: AuthUser, input: ScheduleInput, now: Date = new Date()): number {
  const cand = db.prepare('SELECT id FROM candidates WHERE id = ?').get(input.candidateId);
  if (!cand) throw validationError([{ field: 'candidateId', message: 'Candidate not found' }]);
  check(db, input, now);
  return db.transaction(() => {
    const id = Number(
      db
        .prepare(
          `INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, mode, meeting_link, room, notes, status, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?, 'SCHEDULED', ?)`,
        )
        .run(
          input.candidateId, input.round, input.interviewerId, input.start, input.durationMin, addMinutes(input.start, input.durationMin),
          input.mode, input.mode === 'ONLINE' ? input.meetingLink ?? null : null, input.mode === 'OFFLINE' ? input.room ?? null : null, input.notes ?? null, user.id,
        ).lastInsertRowid,
    );
    writePanel(db, id, input.panelIds);
    recordAudit(db, { entityType: 'Interview', entityId: id, action: 'CREATE', field: 'scheduled_start', newValue: input.start, performedBy: user.id });
    interviewScheduled(db, id, user.id);
    return id;
  })();
}

export type RescheduleInput = Omit<ScheduleInput, 'candidateId' | 'round' | 'notes'> & { reason: string };

/** Same record, new time and/or people. The old values go to the schedule history with the reason. */
export function rescheduleInterview(db: Db, user: AuthUser, id: number, input: RescheduleInput, now: Date = new Date()): void {
  const cur = db.prepare('SELECT * FROM interviews WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!cur) throw notFound('Interview not found');
  if (cur.status !== 'SCHEDULED') throw conflict('Only a scheduled interview can be rescheduled');
  const oldPanel = (db.prepare('SELECT interviewer_id AS id FROM interview_panel_members WHERE interview_id = ?').all(id) as Array<{ id: number }>).map((r) => r.id).sort();
  const newPanel = [...new Set(input.panelIds)].sort();
  const unchanged =
    cur.scheduled_start === input.start && cur.expected_duration_min === input.durationMin && cur.interviewer_id === input.interviewerId &&
    JSON.stringify(oldPanel) === JSON.stringify(newPanel) && cur.mode === input.mode &&
    (cur.meeting_link ?? null) === (input.mode === 'ONLINE' ? input.meetingLink ?? null : null) && (cur.room ?? null) === (input.mode === 'OFFLINE' ? input.room ?? null : null);
  if (unchanged) throw validationError([{ field: 'start', message: 'Change the time, people or location to reschedule' }]);

  check(db, { ...input, candidateId: cur.candidate_id, round: cur.round_name }, now, id);
  const before = { lead: cur.interviewer_id as number | null, panel: oldPanel };
  db.transaction(() => {
    db.prepare(
      `UPDATE interviews SET scheduled_start = ?, expected_duration_min = ?, scheduled_end = ?, interviewer_id = ?, mode = ?, meeting_link = ?, room = ? WHERE id = ?`,
    ).run(
      input.start, input.durationMin, addMinutes(input.start, input.durationMin), input.interviewerId, input.mode,
      input.mode === 'ONLINE' ? input.meetingLink ?? null : null, input.mode === 'OFFLINE' ? input.room ?? null : null, id,
    );
    writePanel(db, id, input.panelIds);
    db.prepare(
      `INSERT INTO interview_schedule_history (interview_id, old_start, new_start, old_interviewer_id, new_interviewer_id, reason, changed_by) VALUES (?,?,?,?,?,?,?)`,
    ).run(id, cur.scheduled_start, input.start, cur.interviewer_id, input.interviewerId, input.reason, user.id);
    recordAudit(db, { entityType: 'Interview', entityId: id, action: 'RESCHEDULE', field: 'scheduled_start', oldValue: cur.scheduled_start, newValue: input.start, reason: input.reason, performedBy: user.id });
    interviewRescheduled(db, id, user.id, before, input.reason);
  })();
}

// --------------------------------------------------------------------------------------------- reads

export interface ScheduleHistoryEntry {
  id: number;
  oldStart: string | null;
  newStart: string | null;
  oldInterviewer: string | null;
  newInterviewer: string | null;
  reason: string | null;
  changedBy: string | null;
  changedAt: string;
}

export interface InterviewFull {
  id: number;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  position: string;
  round: string;
  interviewerId: number | null;
  interviewerName: string | null;
  panel: Array<{ id: number; name: string }>;
  start: string | null;
  end: string | null;
  durationMin: number | null;
  mode: string | null;
  meetingLink: string | null;
  room: string | null;
  notes: string | null;
  status: string;
  cancelReason: string | null;
  history: ScheduleHistoryEntry[];
}

export function getInterview(db: Db, user: AuthUser, id: number): InterviewFull {
  const scope = scopeFor(db, user);
  const r = db
    .prepare(
      `SELECT i.id, i.candidate_id AS candidateId, c.candidate_code AS candidateCode, c.full_name AS candidateName, c.position, i.round_name AS round,
              i.interviewer_id AS interviewerId, iv.name AS interviewerName, i.scheduled_start AS start, i.scheduled_end AS end,
              i.expected_duration_min AS durationMin, i.mode, i.meeting_link AS meetingLink, i.room, i.notes, i.status, i.cancel_reason AS cancelReason
       FROM interviews i JOIN candidates c ON c.id = i.candidate_id LEFT JOIN interviewers iv ON iv.id = i.interviewer_id
       WHERE i.id = ?${scope.sql}`,
    )
    .get(id, ...scope.params) as Omit<InterviewFull, 'panel' | 'history'> | undefined;
  if (!r) throw notFound('Interview not found');
  const panel = db.prepare('SELECT p.id, p.name FROM interview_panel_members pm JOIN interviewers p ON p.id = pm.interviewer_id WHERE pm.interview_id = ? ORDER BY p.name').all(id) as InterviewFull['panel'];
  const history = db
    .prepare(
      `SELECT h.id, h.old_start AS oldStart, h.new_start AS newStart, o.name AS oldInterviewer, n.name AS newInterviewer, h.reason, u.full_name AS changedBy, h.created_at AS changedAt
       FROM interview_schedule_history h LEFT JOIN interviewers o ON o.id = h.old_interviewer_id LEFT JOIN interviewers n ON n.id = h.new_interviewer_id
       LEFT JOIN users u ON u.id = h.changed_by WHERE h.interview_id = ? ORDER BY h.id DESC`,
    )
    .all(id) as ScheduleHistoryEntry[];
  // Interviewers get what they need to run the interview. TA's internal notes and the reschedule history stay with staff.
  if (scope.restricted) return { ...r, notes: null, panel, history: [] };
  return { ...r, panel, history };
}

export interface CalendarItem {
  id: number;
  start: string;
  end: string;
  candidateName: string;
  round: string;
  interviewerName: string | null;
  mode: string | null;
  status: string;
}

const dayStartUtc = (db: Db, date: string) => DateTime.fromISO(date, { zone: getTimezone(db) }).startOf('day').toUTC().toISO()!;

/** Interviews that start on any local date from `from` to `to` (inclusive). */
export function calendar(db: Db, user: AuthUser, from: string, to: string): CalendarItem[] {
  const scope = scopeFor(db, user);
  const endUtc = DateTime.fromISO(to, { zone: getTimezone(db) }).plus({ days: 1 }).startOf('day').toUTC().toISO()!;
  return db
    .prepare(
      `SELECT i.id, i.scheduled_start AS start, i.scheduled_end AS end, c.full_name AS candidateName, i.round_name AS round, iv.name AS interviewerName, i.mode, i.status
       FROM interviews i JOIN candidates c ON c.id = i.candidate_id LEFT JOIN interviewers iv ON iv.id = i.interviewer_id
       WHERE i.scheduled_start >= ? AND i.scheduled_start < ?${scope.sql} ORDER BY i.scheduled_start LIMIT 1000`,
    )
    .all(dayStartUtc(db, from), endUtc, ...scope.params) as CalendarItem[];
}

export interface ListFilters {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  interviewerId?: number;
  candidateId?: number;
  page: number;
  size: number;
  sort?: string;
}

const SORTABLE = { start: 'i.scheduled_start', candidateName: 'c.full_name', round: 'i.round_name', status: 'i.status', interviewerName: 'iv.name', id: 'i.id' };

export function listInterviews(db: Db, user: AuthUser, f: ListFilters) {
  const scope = scopeFor(db, user);
  const where: string[] = ['1 = 1'];
  const params: unknown[] = [];
  if (f.q) { where.push('(c.full_name LIKE ? OR c.candidate_code LIKE ? OR i.round_name LIKE ?)'); params.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`); }
  if (f.status) { where.push('i.status = ?'); params.push(f.status); }
  if (f.from) { where.push('i.scheduled_start >= ?'); params.push(dayStartUtc(db, f.from)); }
  if (f.to) { where.push('i.scheduled_start < ?'); params.push(DateTime.fromISO(f.to, { zone: getTimezone(db) }).plus({ days: 1 }).startOf('day').toUTC().toISO()); }
  if (f.interviewerId) {
    where.push('(i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members x WHERE x.interview_id = i.id AND x.interviewer_id = ?))');
    params.push(f.interviewerId, f.interviewerId);
  }
  if (f.candidateId) { where.push('i.candidate_id = ?'); params.push(f.candidateId); }
  const clause = `WHERE ${where.join(' AND ')}${scope.sql}`;
  const all = [...params, ...scope.params];
  const from = 'FROM interviews i JOIN candidates c ON c.id = i.candidate_id LEFT JOIN interviewers iv ON iv.id = i.interviewer_id';
  const total = (db.prepare(`SELECT COUNT(*) AS n ${from} ${clause}`).get(...all) as { n: number }).n;
  const rows = db
    .prepare(
      `SELECT i.id, i.scheduled_start AS start, i.scheduled_end AS end, i.expected_duration_min AS durationMin, c.id AS candidateId, c.candidate_code AS candidateCode,
              c.full_name AS candidateName, c.position, i.round_name AS round, iv.name AS interviewerName, i.mode, i.status
       ${from} ${clause} ORDER BY ${orderBy(f.sort, SORTABLE, { field: 'start', dir: 'ASC' })} LIMIT ? OFFSET ?`,
    )
    .all(...all, f.size, (f.page - 1) * f.size);
  return { rows, total };
}

/** Booked and free time for one interviewer on a local date. Free slots are gaps inside working hours 09:00–19:00. */
export function availability(db: Db, interviewerId: number, date: string) {
  const iv = db.prepare('SELECT id, name, status FROM interviewers WHERE id = ?').get(interviewerId) as { id: number; name: string; status: string } | undefined;
  if (!iv) throw notFound('Interviewer not found');
  const tz = getTimezone(db);
  const day = DateTime.fromISO(date, { zone: tz }).startOf('day');
  const dayStart = day.toUTC().toISO()!;
  const dayEnd = day.plus({ days: 1 }).toUTC().toISO()!;
  const busy = busySlots(db, interviewerId, dayStart, dayEnd).sort((a, b) => a.scheduled_start.localeCompare(b.scheduled_start));
  const workStart = day.set({ hour: 9 }).toUTC().toISO()!;
  const workEnd = day.set({ hour: 19 }).toUTC().toISO()!;
  const free: Array<{ start: string; end: string }> = [];
  let cursor = workStart;
  for (const b of busy) {
    if (b.scheduled_start > cursor && cursor < workEnd) free.push({ start: cursor, end: b.scheduled_start < workEnd ? b.scheduled_start : workEnd });
    if (b.scheduled_end > cursor) cursor = b.scheduled_end;
  }
  if (cursor < workEnd) free.push({ start: cursor, end: workEnd });
  return {
    interviewerId: iv.id,
    interviewerName: iv.name,
    active: iv.status === 'ACTIVE',
    date,
    timezone: tz,
    workingHours: { start: workStart, end: workEnd },
    busy: busy.map((b) => ({ interviewId: b.id, start: b.scheduled_start, end: b.scheduled_end, round: b.round_name, candidateName: b.candidate })),
    free,
  };
}

/** Active-candidate search for the scheduling form (full candidate management arrives with module 05). */
export function searchCandidates(db: Db, q: string, limit = 20) {
  const like = `%${q}%`;
  return db
    .prepare(
      `SELECT c.id, c.candidate_code AS code, c.full_name AS fullName, c.email, c.mobile, c.position, d.name AS department
       FROM candidates c LEFT JOIN departments d ON d.id = c.department_id
       WHERE c.full_name LIKE ? OR c.candidate_code LIKE ? OR c.email LIKE ? OR c.mobile LIKE ? ORDER BY c.full_name LIMIT ?`,
    )
    .all(like, like, like, like, limit);
}
