import type { Db } from '../db/database.js';
import { badRequest, conflict, forbidden, notFound } from '../errors/AppError.js';
import type { AuthUser } from '../security/auth.js';
import { intSetting } from './settingsService.js';
import { candidateArrived } from './notificationService.js';
import { recordAudit } from '../utils/audit.js';
import { orderBy } from '../utils/pagination.js';
import { getSetting, getTimezone, localDayRange, minutesBetween, dayRangeOfDate } from '../utils/time.js';
import { scopeFor } from './dashboardService.js';

export type VisitStatus = 'EXPECTED' | 'ARRIVED' | 'WAITING' | 'IN_PROGRESS' | 'COMPLETED' | 'CHECKED_OUT' | 'NO_SHOW' | 'CANCELLED';

interface VisitRow {
  id: number;
  candidate_id: number;
  visit_date: string;
  entry_time: string | null;
  exit_time: string | null;
  visit_status: VisitStatus;
}

interface InterviewRow {
  id: number;
  candidate_id: number;
  round_name: string;
  interviewer_id: number | null;
  scheduled_start: string | null;
  status: string;
  actual_start: string | null;
  actual_end: string | null;
}

const dayOf = (db: Db, date: string) => {
  // A local calendar date to its UTC range: take noon UTC of that date as an anchor inside the zone's day.
  const tz = getTimezone(db);
  return dayRangeOfDate(tz, date);
};

const interviewsOfVisit = (db: Db, v: Pick<VisitRow, 'candidate_id' | 'visit_date'>): InterviewRow[] => {
  const { startUtc, endUtc } = dayOf(db, v.visit_date);
  return db
    .prepare(
      `SELECT id, candidate_id, round_name, interviewer_id, scheduled_start, status, actual_start, actual_end
       FROM interviews WHERE candidate_id = ? AND scheduled_start >= ? AND scheduled_start < ? ORDER BY scheduled_start, id`,
    )
    .all(v.candidate_id, startUtc, endUtc) as InterviewRow[];
};

/**
 * Brings visit rows for a date up to date with the interviews and the clock:
 * 1. every candidate with an interview that day gets a visit (Expected);
 * 2. an arrived candidate whose scheduled time has passed becomes Waiting;
 * 3. an Expected candidate who has not arrived within the grace period becomes No Show (their scheduled interviews too);
 * 4. a visit whose interviews are all cancelled becomes Cancelled (and back to Expected if one is rescheduled).
 * Idempotent and cheap, so it runs before every read.
 */
export function refreshVisits(db: Db, date: string, now: Date = new Date()): void {
  const tz = getTimezone(db);
  const isToday = localDayRange(tz, now).date === date;
  const grace = intSetting(db, 'no_show_grace_minutes', 30);
  const { startUtc, endUtc } = dayOf(db, date);
  const nowIso = now.toISOString();

  db.transaction(() => {
    db.prepare(
      `INSERT OR IGNORE INTO candidate_attendance (candidate_id, visit_date)
       SELECT DISTINCT candidate_id, ? FROM interviews WHERE scheduled_start >= ? AND scheduled_start < ?`,
    ).run(date, startUtc, endUtc);

    const visits = db.prepare('SELECT * FROM candidate_attendance WHERE visit_date = ?').all(date) as VisitRow[];
    for (const v of visits) {
      const list = interviewsOfVisit(db, v);
      const scheduled = list.filter((i) => i.status === 'SCHEDULED');
      const setStatus = (status: VisitStatus) => db.prepare('UPDATE candidate_attendance SET visit_status = ? WHERE id = ?').run(status, v.id);

      if (v.visit_status === 'EXPECTED' || v.visit_status === 'CANCELLED') {
        if (list.length > 0 && list.every((i) => i.status === 'CANCELLED')) {
          if (v.visit_status !== 'CANCELLED') setStatus('CANCELLED');
          continue;
        }
        if (v.visit_status === 'CANCELLED') {
          if (scheduled.length > 0) setStatus('EXPECTED');
          continue;
        }
        // An interview already marked No Show (for example from the dashboard) means the visit is No Show too.
        if (!v.entry_time && scheduled.length === 0 && list.some((i) => i.status === 'NO_SHOW') && list.every((i) => i.status === 'NO_SHOW' || i.status === 'CANCELLED')) {
          setStatus('NO_SHOW');
          continue;
        }
        const first = scheduled[0]?.scheduled_start;
        if (!v.entry_time && first && Date.parse(first) + grace * 60_000 < now.getTime()) {
          setStatus('NO_SHOW');
          db.prepare(`UPDATE interviews SET status = 'NO_SHOW' WHERE id IN (${scheduled.map(() => '?').join(',')})`).run(...scheduled.map((i) => i.id));
          recordAudit(db, { entityType: 'Attendance', entityId: v.id, action: 'AUTO_NO_SHOW', field: 'visit_status', oldValue: 'EXPECTED', newValue: 'NO_SHOW', reason: `Not arrived ${grace} minutes after the scheduled time` });
        }
      } else if (v.visit_status === 'ARRIVED' && isToday) {
        const first = scheduled[0]?.scheduled_start;
        if (first && first <= nowIso) setStatus('WAITING');
      }
    }
  })();
}

export interface TrackingInterview {
  id: number;
  round: string;
  scheduledStart: string | null;
  status: string;
  actualStart: string | null;
  actualEnd: string | null;
  interviewerName: string | null;
  /** True when the signed-in user may start or end this interview. */
  canProgress: boolean;
}

export interface TrackingRow {
  visitId: number;
  date: string;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  contactNumber: string | null;
  position: string;
  scheduledStart: string | null;
  entryTime: string | null;
  interviewStart: string | null;
  interviewEnd: string | null;
  exitTime: string | null;
  waitingMinutes: number | null;
  interviewMinutes: number | null;
  officeMinutes: number | null;
  waitingExceeded: boolean;
  status: VisitStatus;
  isWalkIn: boolean;
  addedBy: string | null;
  interviews: TrackingInterview[];
}

export interface TrackingFilters {
  date?: string;
  q?: string;
  position?: string;
  status?: VisitStatus;
  page: number;
  size: number;
  sort?: string;
}

const SORTABLE = {
  scheduledStart: 'firstStart',
  candidateName: 'c.full_name',
  entryTime: 'a.entry_time',
  status: 'a.visit_status',
  position: 'c.position',
  id: 'a.id',
};

const canProgressFor = (user: AuthUser, myInterviewerId: number | null, i: InterviewRow, panel: Set<number>): boolean =>
  user.roles.some((r) => r === 'ADMIN' || r === 'TA') || (myInterviewerId !== null && (i.interviewer_id === myInterviewerId || panel.has(i.id)));

function buildRow(db: Db, user: AuthUser, v: Record<string, any>, now: Date, threshold: number, restricted: boolean, myId: number | null): TrackingRow {
  const interviews = interviewsOfVisit(db, { candidate_id: v.candidateId, visit_date: v.date });
  const panelIds = new Set<number>(
    myId === null
      ? []
      : (db.prepare('SELECT interview_id AS id FROM interview_panel_members WHERE interviewer_id = ?').all(myId) as Array<{ id: number }>).map((r) => r.id),
  );
  const mine = restricted ? interviews.filter((i) => i.interviewer_id === myId || panelIds.has(i.id)) : interviews;
  const names = new Map((db.prepare('SELECT id, name FROM interviewers').all() as Array<{ id: number; name: string }>).map((r) => [r.id, r.name]));

  const started = mine.filter((i) => i.actual_start).map((i) => i.actual_start!).sort();
  const ended = mine.filter((i) => i.actual_end).map((i) => i.actual_end!).sort();
  const firstStart = started[0] ?? null;
  const entry: string | null = v.entryTime;
  const exit: string | null = v.exitTime;

  // Waiting: entry to first start; while nobody has started yet it keeps counting up (until check-out).
  const waitingMinutes = entry ? (firstStart ? minutesBetween(entry, firstStart) : exit ? null : minutesBetween(entry, now.toISOString())) : null;
  const interviewMinutes = mine.reduce((sum, i) => sum + (minutesBetween(i.actual_start, i.actual_end) ?? 0), 0);
  const active = mine.filter((i) => i.status !== 'CANCELLED');

  return {
    visitId: v.visitId,
    date: v.date,
    candidateId: v.candidateId,
    candidateCode: v.candidateCode,
    candidateName: v.candidateName,
    contactNumber: restricted ? null : v.contactNumber,
    position: v.position,
    scheduledStart: (active[0] ?? mine[0])?.scheduled_start ?? null,
    entryTime: entry,
    interviewStart: firstStart,
    interviewEnd: ended.length ? ended[ended.length - 1] : null,
    exitTime: exit,
    waitingMinutes,
    interviewMinutes: ended.length ? interviewMinutes : null,
    officeMinutes: minutesBetween(entry, exit),
    waitingExceeded: waitingMinutes !== null && waitingMinutes > threshold && !firstStart && !exit,
    status: v.status,
    isWalkIn: !!v.isWalkIn,
    addedBy: v.addedBy,
    interviews: mine.map((i) => ({
      id: i.id,
      round: i.round_name,
      scheduledStart: i.scheduled_start,
      status: i.status,
      actualStart: i.actual_start,
      actualEnd: i.actual_end,
      interviewerName: i.interviewer_id ? (names.get(i.interviewer_id) ?? null) : null,
      canProgress: canProgressFor(user, myId, i, panelIds),
    })),
  };
}

const VISIT_SELECT = `
  SELECT a.id AS visitId, a.visit_date AS date, a.entry_time AS entryTime, a.exit_time AS exitTime, a.visit_status AS status,
         a.is_walk_in AS isWalkIn, u.full_name AS addedBy,
         c.id AS candidateId, c.candidate_code AS candidateCode, c.full_name AS candidateName, c.mobile AS contactNumber, c.position,
         (SELECT MIN(i.scheduled_start) FROM interviews i WHERE i.candidate_id = a.candidate_id AND i.scheduled_start >= ? AND i.scheduled_start < ?) AS firstStart
  FROM candidate_attendance a
  JOIN candidates c ON c.id = a.candidate_id
  LEFT JOIN users u ON u.id = a.added_by`;

export function listTracking(db: Db, user: AuthUser, f: TrackingFilters, now: Date = new Date()) {
  const tz = getTimezone(db);
  const date = f.date ?? localDayRange(tz, now).date;
  refreshVisits(db, date, now);
  const { startUtc, endUtc } = dayOf(db, date);
  const threshold = Number(getSetting(db, 'waiting_threshold_minutes')) || 15;

  const scope = scopeFor(db, user);
  const where = ['a.visit_date = ?'];
  const params: unknown[] = [startUtc, endUtc, date];
  if (scope.restricted) {
    // Only candidates who have one of the interviewer's own interviews that day.
    where.push(`EXISTS (SELECT 1 FROM interviews i WHERE i.candidate_id = a.candidate_id AND i.scheduled_start >= ? AND i.scheduled_start < ?${scope.sql})`);
    params.push(startUtc, endUtc, ...scope.params);
  }
  if (f.q) {
    where.push('(c.full_name LIKE ? OR c.candidate_code LIKE ?)');
    params.push(`%${f.q}%`, `%${f.q}%`);
  }
  if (f.position) {
    where.push('c.position LIKE ?');
    params.push(`%${f.position}%`);
  }
  if (f.status) {
    where.push('a.visit_status = ?');
    params.push(f.status);
  }
  const clause = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM candidate_attendance a JOIN candidates c ON c.id = a.candidate_id WHERE ${clause}`).get(...params.slice(2)) as { n: number }).n;
  const order = orderBy(f.sort, SORTABLE, { field: 'scheduledStart', dir: 'ASC' });
  const raw = db.prepare(`${VISIT_SELECT} WHERE ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, f.size, (f.page - 1) * f.size) as Array<Record<string, any>>;

  const myId = scope.restricted ? ((db.prepare('SELECT id FROM interviewers WHERE user_id = ?').get(user.id) as { id: number } | undefined)?.id ?? null) : null;
  const rows = raw.map((v) => buildRow(db, user, v, now, threshold, scope.restricted, myId));
  return { rows, total, date, threshold, timezone: tz };
}

// ---------------------------------------------------------------------------------------------
// Events. Every timestamp is taken from the server clock; clients cannot supply one.
// ---------------------------------------------------------------------------------------------

const loadVisit = (db: Db, id: number): VisitRow => {
  const v = db.prepare('SELECT * FROM candidate_attendance WHERE id = ?').get(id) as VisitRow | undefined;
  if (!v) throw notFound('Visit not found');
  return v;
};

const audit = (db: Db, user: AuthUser, v: VisitRow, action: string, oldStatus: string, newStatus: string, extra: { reason?: string } = {}) =>
  recordAudit(db, { entityType: 'Attendance', entityId: v.id, action, field: 'visit_status', oldValue: oldStatus, newValue: newStatus, reason: extra.reason ?? null, performedBy: user.id });

/** Arrival, departure and No Show describe what happens today; another day's visit cannot be changed this way. */
const assertToday = (db: Db, v: VisitRow, now: Date): void => {
  if (v.visit_date !== localDayRange(getTimezone(db), now).date) throw conflict("Only today's visits can be checked in, checked out or marked No Show");
};

/** Interviewers involved in an interview: the lead and the panel. */
const peopleOf = (db: Db, interviewId: number, lead: number | null): number[] => {
  const panel = db.prepare('SELECT interviewer_id AS id FROM interview_panel_members WHERE interview_id = ?').all(interviewId) as Array<{ id: number }>;
  return [...new Set([...(lead ? [lead] : []), ...panel.map((p) => p.id)])];
};

/**
 * A late arrival puts No Show interviews back, but only those whose interviewers are still free: the slot may have been
 * given to someone else meanwhile. The rest stay No Show, so TA reschedules them (no double booking).
 */
function restoreNoShowInterviews(db: Db, v: VisitRow): void {
  const { startUtc, endUtc } = dayOf(db, v.visit_date);
  const candidates = db
    .prepare(`SELECT id, interviewer_id, scheduled_start, scheduled_end FROM interviews WHERE candidate_id = ? AND status = 'NO_SHOW' AND scheduled_start >= ? AND scheduled_start < ?`)
    .all(v.candidate_id, startUtc, endUtc) as Array<{ id: number; interviewer_id: number | null; scheduled_start: string; scheduled_end: string }>;
  for (const iv of candidates) {
    const people = peopleOf(db, iv.id, iv.interviewer_id);
    const overlapping = db
      .prepare(`SELECT id, interviewer_id FROM interviews WHERE id <> ? AND status IN ('SCHEDULED', 'IN_PROGRESS') AND scheduled_start < ? AND scheduled_end > ?`)
      .all(iv.id, iv.scheduled_end, iv.scheduled_start) as Array<{ id: number; interviewer_id: number | null }>;
    const clash = overlapping.some((o) => peopleOf(db, o.id, o.interviewer_id).some((p) => people.includes(p)));
    if (!clash) db.prepare(`UPDATE interviews SET status = 'SCHEDULED' WHERE id = ?`).run(iv.id);
  }
}

export function checkIn(db: Db, user: AuthUser, visitId: number, now: Date = new Date()) {
  const v = loadVisit(db, visitId);
  assertToday(db, v, now);
  if (v.entry_time) throw conflict('This candidate is already checked in');
  if (v.visit_status !== 'EXPECTED' && v.visit_status !== 'NO_SHOW') throw conflict(`A candidate whose visit is ${v.visit_status.replace('_', ' ').toLowerCase()} cannot be checked in`);
  const t = now.toISOString();
  db.transaction(() => {
    db.prepare(`UPDATE candidate_attendance SET entry_time = ?, visit_status = 'ARRIVED', added_by = COALESCE(added_by, ?) WHERE id = ?`).run(t, user.id, v.id);
    if (v.visit_status === 'NO_SHOW') {
      // A late arrival after an automatic or manual No Show: put the interviews back.
      restoreNoShowInterviews(db, v);
    }
    audit(db, user, v, 'CHECK_IN', v.visit_status, 'ARRIVED');
    candidateArrived(db, v.candidate_id, user.id);
  })();
  refreshVisits(db, v.visit_date, now);
  return loadVisit(db, v.id);
}

export function checkOut(db: Db, user: AuthUser, visitId: number, now: Date = new Date()) {
  const v = loadVisit(db, visitId);
  assertToday(db, v, now);
  if (v.exit_time) throw conflict('This candidate is already checked out');
  if (!v.entry_time) throw conflict('The candidate has not checked in yet');
  if (v.visit_status === 'IN_PROGRESS') throw conflict('An interview is still in progress; end it before checking out');
  db.transaction(() => {
    db.prepare(`UPDATE candidate_attendance SET exit_time = ?, visit_status = 'CHECKED_OUT' WHERE id = ?`).run(now.toISOString(), v.id);
    audit(db, user, v, 'CHECK_OUT', v.visit_status, 'CHECKED_OUT');
  })();
  return loadVisit(db, v.id);
}

export function markNoShow(db: Db, user: AuthUser, visitId: number, now: Date = new Date()) {
  const v = loadVisit(db, visitId);
  assertToday(db, v, now);
  if (v.visit_status !== 'EXPECTED') throw conflict('Only a candidate who has not arrived can be marked No Show');
  db.transaction(() => {
    db.prepare(`UPDATE candidate_attendance SET visit_status = 'NO_SHOW' WHERE id = ?`).run(v.id);
    const { startUtc, endUtc } = dayOf(db, v.visit_date);
    db.prepare(`UPDATE interviews SET status = 'NO_SHOW' WHERE candidate_id = ? AND status = 'SCHEDULED' AND scheduled_start >= ? AND scheduled_start < ?`).run(v.candidate_id, startUtc, endUtc);
    audit(db, user, v, 'MARK_NO_SHOW', 'EXPECTED', 'NO_SHOW');
  })();
  return loadVisit(db, v.id);
}

function authorizeProgress(db: Db, user: AuthUser, interview: InterviewRow): void {
  if (user.roles.some((r) => r === 'ADMIN' || r === 'TA')) return;
  const me = db.prepare('SELECT id FROM interviewers WHERE user_id = ?').get(user.id) as { id: number } | undefined;
  const onPanel = me && db.prepare('SELECT 1 FROM interview_panel_members WHERE interview_id = ? AND interviewer_id = ?').get(interview.id, me.id);
  if (!me || (interview.interviewer_id !== me.id && !onPanel)) throw forbidden('You are not assigned to this interview');
}

const loadInterview = (db: Db, visit: VisitRow, interviewId: number): InterviewRow => {
  const i = interviewsOfVisit(db, visit).find((x) => x.id === interviewId);
  if (!i) throw notFound('Interview not found for this visit');
  return i;
};

export function startInterview(db: Db, user: AuthUser, visitId: number, interviewId: number, now: Date = new Date()) {
  const v = loadVisit(db, visitId);
  const i = loadInterview(db, v, interviewId);
  authorizeProgress(db, user, i);
  if (!v.entry_time || v.exit_time) throw conflict('The candidate must be checked in before the interview can start');
  if (v.visit_status === 'IN_PROGRESS') throw conflict('Another interview is already in progress for this candidate');
  if (i.status !== 'SCHEDULED') throw conflict(`Only a scheduled interview can be started (this one is ${i.status.replace('_', ' ').toLowerCase()})`);
  db.transaction(() => {
    db.prepare(`UPDATE interviews SET status = 'IN_PROGRESS', actual_start = ? WHERE id = ?`).run(now.toISOString(), i.id);
    db.prepare(`UPDATE candidate_attendance SET visit_status = 'IN_PROGRESS' WHERE id = ?`).run(v.id);
    recordAudit(db, { entityType: 'Interview', entityId: i.id, action: 'START', field: 'status', oldValue: 'SCHEDULED', newValue: 'IN_PROGRESS', performedBy: user.id });
    audit(db, user, v, 'START_INTERVIEW', v.visit_status, 'IN_PROGRESS');
  })();
  return loadVisit(db, v.id);
}

export function endInterview(db: Db, user: AuthUser, visitId: number, interviewId: number, now: Date = new Date()) {
  const v = loadVisit(db, visitId);
  const i = loadInterview(db, v, interviewId);
  authorizeProgress(db, user, i);
  if (i.status !== 'IN_PROGRESS') throw conflict('Only an interview in progress can be ended');
  db.transaction(() => {
    db.prepare(`UPDATE interviews SET status = 'COMPLETED', actual_end = ? WHERE id = ?`).run(now.toISOString(), i.id);
    db.prepare(`UPDATE candidate_attendance SET visit_status = 'COMPLETED' WHERE id = ?`).run(v.id);
    recordAudit(db, { entityType: 'Interview', entityId: i.id, action: 'END', field: 'status', oldValue: 'IN_PROGRESS', newValue: 'COMPLETED', performedBy: user.id });
    audit(db, user, v, 'END_INTERVIEW', v.visit_status, 'COMPLETED');
  })();
  return loadVisit(db, v.id);
}

// ---------------------------------------------------------------------------------------------
// Admin corrections
// ---------------------------------------------------------------------------------------------

export type CorrectableField = 'entryTime' | 'exitTime' | 'interviewStart' | 'interviewEnd';

export function correctTime(
  db: Db,
  user: AuthUser,
  visitId: number,
  input: { field: CorrectableField; value: string; reason: string; interviewId?: number },
) {
  const v = loadVisit(db, visitId);
  const isInterviewField = input.field === 'interviewStart' || input.field === 'interviewEnd';
  if (isInterviewField && !input.interviewId) throw badRequest('interviewId is required to correct an interview time', [{ field: 'interviewId', message: 'Choose the interview' }]);
  const interview = isInterviewField ? loadInterview(db, v, input.interviewId!) : null;

  const current =
    input.field === 'entryTime' ? v.entry_time : input.field === 'exitTime' ? v.exit_time : input.field === 'interviewStart' ? interview!.actual_start : interview!.actual_end;
  if (!current) throw conflict('That time has not been recorded yet, so there is nothing to correct');

  // Proposed values after the change, then check the order entry <= start < end <= exit across the whole visit.
  const entry = input.field === 'entryTime' ? input.value : v.entry_time;
  const exit = input.field === 'exitTime' ? input.value : v.exit_time;
  const all = interviewsOfVisit(db, v).map((i) => ({
    id: i.id,
    start: i.id === interview?.id && input.field === 'interviewStart' ? input.value : i.actual_start,
    end: i.id === interview?.id && input.field === 'interviewEnd' ? input.value : i.actual_end,
  }));
  const fail = (message: string): never => {
    throw badRequest(message, [{ field: 'value', message }]);
  };
  if (entry && exit && Date.parse(entry) > Date.parse(exit)) fail('Entry time cannot be after exit time');
  for (const i of all) {
    if (i.start && entry && Date.parse(i.start) < Date.parse(entry)) fail('An interview cannot start before the candidate entered');
    if (i.start && i.end && Date.parse(i.end) <= Date.parse(i.start)) fail('Interview end must be after its start');
    if (i.end && exit && Date.parse(i.end) > Date.parse(exit)) fail('An interview cannot end after the candidate left');
  }
  if (Date.parse(input.value) > Date.now() + 60_000) fail('A time cannot be in the future');

  db.transaction(() => {
    if (input.field === 'entryTime') db.prepare('UPDATE candidate_attendance SET entry_time = ? WHERE id = ?').run(input.value, v.id);
    else if (input.field === 'exitTime') db.prepare('UPDATE candidate_attendance SET exit_time = ? WHERE id = ?').run(input.value, v.id);
    else db.prepare(`UPDATE interviews SET ${input.field === 'interviewStart' ? 'actual_start' : 'actual_end'} = ? WHERE id = ?`).run(input.value, interview!.id);
    recordAudit(db, {
      entityType: isInterviewField ? 'Interview' : 'Attendance',
      entityId: isInterviewField ? interview!.id : v.id,
      action: 'CORRECT_TIME',
      field: input.field,
      oldValue: current,
      newValue: input.value,
      reason: input.reason,
      performedBy: user.id,
    });
  })();
  return loadVisit(db, v.id);
}

export interface HistoryEntry {
  id: number;
  action: string;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  performedBy: string | null;
  performedAt: string;
}

/** Audit trail for a visit and its interviews, newest first. */
export function visitHistory(db: Db, visitId: number): HistoryEntry[] {
  const v = loadVisit(db, visitId);
  const ids = interviewsOfVisit(db, v).map((i) => i.id);
  const marks = ids.map(() => '?').join(',');
  return db
    .prepare(
      `SELECT l.id, l.action, l.field, l.old_value AS oldValue, l.new_value AS newValue, l.reason, u.full_name AS performedBy, l.performed_at AS performedAt
       FROM audit_logs l LEFT JOIN users u ON u.id = l.performed_by
       WHERE (l.entity_type = 'Attendance' AND l.entity_id = ?)${ids.length ? ` OR (l.entity_type = 'Interview' AND l.entity_id IN (${marks}))` : ''}
       ORDER BY l.id DESC`,
    )
    .all(String(v.id), ...ids.map(String)) as HistoryEntry[];
}

/** One visit as a table row, for the response to an event. */
export function trackingRow(db: Db, user: AuthUser, visitId: number, now: Date = new Date()): TrackingRow {
  const v = loadVisit(db, visitId);
  const { startUtc, endUtc } = dayOf(db, v.visit_date);
  const raw = db.prepare(`${VISIT_SELECT} WHERE a.id = ?`).get(startUtc, endUtc, v.id) as Record<string, any>;
  const scope = scopeFor(db, user);
  const myId = scope.restricted ? ((db.prepare('SELECT id FROM interviewers WHERE user_id = ?').get(user.id) as { id: number } | undefined)?.id ?? null) : null;
  return buildRow(db, user, raw, now, Number(getSetting(db, 'waiting_threshold_minutes')) || 15, scope.restricted, myId);
}
