import type { Db } from '../db/database.js';
import type { AuthUser } from '../security/auth.js';
import { getTimezone, localDayRange, type DayRange } from '../utils/time.js';
import { orderBy } from '../utils/pagination.js';

export interface Scope {
  /** SQL fragment restricting interviews (alias i) to what the user may see. Empty for staff roles. */
  sql: string;
  params: unknown[];
  /** True for interviewers: only their own interviews, and no contact details. */
  restricted: boolean;
}

/** Interviewers (and nobody else) see only interviews where they are the interviewer or a panel member. */
export function scopeFor(db: Db, user: AuthUser): Scope {
  const staff = user.roles.some((r) => r === 'ADMIN' || r === 'TA' || r === 'RECEPTION');
  if (staff) return { sql: '', params: [], restricted: false };
  const me = db.prepare('SELECT id FROM interviewers WHERE user_id = ?').get(user.id) as { id: number } | undefined;
  if (!me) return { sql: ' AND 1 = 0', params: [], restricted: true };
  return {
    sql: ` AND (i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members pm WHERE pm.interview_id = i.id AND pm.interviewer_id = ?))`,
    params: [me.id, me.id],
    restricted: true,
  };
}

export interface DashboardSummary {
  date: string;
  timezone: string;
  todaysInterviews: number;
  upcomingInterviews: number;
  completedInterviews: number;
  interviewsInProgress: number;
  candidatesArrived: number;
  candidatesYetToArrive: number;
  cancelledInterviews: number;
  noShowCandidates: number;
}

const count = (db: Db, sql: string, params: unknown[]): number => (db.prepare(sql).get(...params) as { n: number }).n ?? 0;

/**
 * The eight dashboard cards. Definitions (also in the module's requirements.md):
 * - Today's: every interview scheduled for today's local date, whatever its status.
 * - Completed / In Progress / Cancelled / No-Show: today's interviews in that status.
 * - Upcoming: Scheduled interviews starting after today.
 * - Arrived: candidates with an entry time recorded for today's visit.
 * - Yet to arrive: candidates with a Scheduled interview today and no entry time yet.
 */
export function summary(db: Db, user: AuthUser, now: Date = new Date()): DashboardSummary {
  const tz = getTimezone(db);
  const day = localDayRange(tz, now);
  const scope = scopeFor(db, user);
  const today = `i.scheduled_start >= ? AND i.scheduled_start < ?${scope.sql}`;
  const todayParams = [day.startUtc, day.endUtc, ...scope.params];

  const byStatus = db
    .prepare(`SELECT i.status AS status, COUNT(*) AS n FROM interviews i WHERE ${today} GROUP BY i.status`)
    .all(...todayParams) as Array<{ status: string; n: number }>;
  const n = (status: string) => byStatus.find((r) => r.status === status)?.n ?? 0;
  const total = byStatus.reduce((sum, r) => sum + r.n, 0);

  const upcoming = count(
    db,
    `SELECT COUNT(*) AS n FROM interviews i WHERE i.status = 'SCHEDULED' AND i.scheduled_start >= ?${scope.sql}`,
    [day.endUtc, ...scope.params],
  );

  // Staff see every arrival (including walk-ins with no interview yet); interviewers only their own candidates.
  const arrived = scope.restricted
    ? count(
        db,
        `SELECT COUNT(DISTINCT i.candidate_id) AS n FROM interviews i
         JOIN candidate_attendance a ON a.candidate_id = i.candidate_id AND a.visit_date = ? AND a.entry_time IS NOT NULL
         WHERE ${today} AND i.status <> 'CANCELLED'`,
        [day.date, ...todayParams],
      )
    : count(db, `SELECT COUNT(*) AS n FROM candidate_attendance WHERE visit_date = ? AND entry_time IS NOT NULL`, [day.date]);

  const yetToArrive = count(
    db,
    `SELECT COUNT(DISTINCT i.candidate_id) AS n FROM interviews i
     WHERE ${today} AND i.status = 'SCHEDULED'
       AND NOT EXISTS (SELECT 1 FROM candidate_attendance a WHERE a.candidate_id = i.candidate_id AND a.visit_date = ? AND a.entry_time IS NOT NULL)`,
    [...todayParams, day.date],
  );

  return {
    date: day.date,
    timezone: tz,
    todaysInterviews: total,
    upcomingInterviews: upcoming,
    completedInterviews: n('COMPLETED'),
    interviewsInProgress: n('IN_PROGRESS'),
    candidatesArrived: arrived,
    candidatesYetToArrive: yetToArrive,
    cancelledInterviews: n('CANCELLED'),
    noShowCandidates: n('NO_SHOW'),
  };
}

export interface ListFilters {
  scope: 'today' | 'upcoming';
  q?: string;
  status?: string;
  departmentId?: number;
  interviewerId?: number;
  mode?: string;
  page: number;
  size: number;
  sort?: string;
}

export interface ScheduleRow {
  id: number;
  scheduledStart: string | null;
  expectedDurationMin: number | null;
  round: string;
  mode: string | null;
  status: string;
  isWalkIn: boolean;
  candidateId: number;
  candidateCode: string;
  candidateName: string;
  contactNumber: string | null;
  position: string;
  department: string | null;
  interviewerId: number | null;
  interviewerName: string | null;
  panelMembers: string[];
}

const SORTABLE = {
  scheduledStart: 'i.scheduled_start',
  candidateName: 'c.full_name',
  candidateCode: 'c.candidate_code',
  position: 'c.position',
  department: 'd.name',
  status: 'i.status',
  round: 'i.round_name',
  id: 'i.id',
};

/** The shared SELECT for schedule rows and the detail view. */
const ROW_SELECT = `
  SELECT i.id, i.scheduled_start AS scheduledStart, i.expected_duration_min AS expectedDurationMin, i.round_name AS round,
         i.mode, i.status, i.is_walk_in AS isWalkIn,
         c.id AS candidateId, c.candidate_code AS candidateCode, c.full_name AS candidateName, c.mobile AS contactNumber,
         c.position, d.name AS department, iv.id AS interviewerId, iv.name AS interviewerName,
         (SELECT GROUP_CONCAT(p.name, '||') FROM interview_panel_members pm JOIN interviewers p ON p.id = pm.interviewer_id
           WHERE pm.interview_id = i.id) AS panel
  FROM interviews i
  JOIN candidates c ON c.id = i.candidate_id
  LEFT JOIN departments d ON d.id = c.department_id
  LEFT JOIN interviewers iv ON iv.id = i.interviewer_id`;

type RawRow = Omit<ScheduleRow, 'panelMembers' | 'isWalkIn'> & { isWalkIn: number; panel: string | null };

const toRow = (raw: RawRow, restricted: boolean): ScheduleRow => {
  const { panel, isWalkIn, ...rest } = raw;
  return {
    ...rest,
    isWalkIn: !!isWalkIn,
    // Personal contact details are not shown to interviewers.
    contactNumber: restricted ? null : rest.contactNumber,
    panelMembers: panel ? panel.split('||') : [],
  };
};

export function listInterviews(db: Db, user: AuthUser, f: ListFilters, now: Date = new Date()) {
  const day: DayRange = localDayRange(getTimezone(db), now);
  const scope = scopeFor(db, user);
  const where: string[] = [];
  const params: unknown[] = [];

  if (f.scope === 'today') {
    where.push('i.scheduled_start >= ? AND i.scheduled_start < ?');
    params.push(day.startUtc, day.endUtc);
  } else {
    where.push(`i.status = 'SCHEDULED' AND i.scheduled_start >= ?`);
    params.push(day.endUtc);
  }
  if (f.q) {
    // A restricted interviewer must not be able to find a hidden field (the mobile number) by searching on it.
    where.push(scope.restricted ? '(c.full_name LIKE ? OR c.candidate_code LIKE ? OR c.position LIKE ?)' : '(c.full_name LIKE ? OR c.candidate_code LIKE ? OR c.mobile LIKE ? OR c.position LIKE ?)');
    const like = `%${f.q}%`;
    params.push(...(scope.restricted ? [like, like, like] : [like, like, like, like]));
  }
  if (f.status) {
    where.push('i.status = ?');
    params.push(f.status);
  }
  if (f.departmentId) {
    where.push('c.department_id = ?');
    params.push(f.departmentId);
  }
  if (f.interviewerId) {
    where.push('(i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members x WHERE x.interview_id = i.id AND x.interviewer_id = ?))');
    params.push(f.interviewerId, f.interviewerId);
  }
  if (f.mode) {
    where.push('i.mode = ?');
    params.push(f.mode);
  }

  const clause = `WHERE ${where.join(' AND ')}${scope.sql}`;
  const all = [...params, ...scope.params];
  const total = count(
    db,
    `SELECT COUNT(*) AS n FROM interviews i JOIN candidates c ON c.id = i.candidate_id LEFT JOIN departments d ON d.id = c.department_id ${clause}`,
    all,
  );
  const rows = db
    .prepare(`${ROW_SELECT} ${clause} ORDER BY ${orderBy(f.sort, SORTABLE, { field: 'scheduledStart', dir: 'ASC' })} LIMIT ? OFFSET ?`)
    .all(...all, f.size, (f.page - 1) * f.size) as RawRow[];
  return { rows: rows.map((r) => toRow(r, scope.restricted)), total };
}

export interface InterviewDetail extends ScheduleRow {
  notes: string | null;
  room: string | null;
  meetingLink: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  cancelReason: string | null;
  candidate: {
    id: number;
    code: string;
    fullName: string;
    email: string | null;
    mobile: string | null;
    position: string;
    department: string | null;
    totalExperienceYears: number | null;
    source: string | null;
  };
}

/** Interview plus candidate details. Returns null if it does not exist or the user may not see it. */
export function interviewDetail(db: Db, user: AuthUser, id: number): InterviewDetail | null {
  const scope = scopeFor(db, user);
  const raw = db.prepare(`${ROW_SELECT} WHERE i.id = ?${scope.sql}`).get(id, ...scope.params) as RawRow | undefined;
  if (!raw) return null;
  const extra = db
    .prepare(
      `SELECT i.notes, i.room, i.meeting_link AS meetingLink, i.actual_start AS actualStart, i.actual_end AS actualEnd,
              i.cancel_reason AS cancelReason, c.email, c.total_experience_years AS exp, c.source
       FROM interviews i JOIN candidates c ON c.id = i.candidate_id WHERE i.id = ?`,
    )
    .get(id) as {
    notes: string | null; room: string | null; meetingLink: string | null; actualStart: string | null; actualEnd: string | null;
    cancelReason: string | null; email: string; exp: number | null; source: string | null;
  };
  const row = toRow(raw, scope.restricted);
  // Reception sees the short candidate record, as in the candidate API: no email, experience or source.
  const fullRecord = user.roles.includes('ADMIN') || user.roles.includes('TA') || user.roles.includes('INTERVIEWER');
  return {
    ...row,
    notes: extra.notes,
    room: extra.room,
    meetingLink: extra.meetingLink,
    actualStart: extra.actualStart,
    actualEnd: extra.actualEnd,
    cancelReason: extra.cancelReason,
    candidate: {
      id: row.candidateId,
      code: row.candidateCode,
      fullName: row.candidateName,
      // Interviewers see name, position, experience and resume only.
      email: scope.restricted || !fullRecord ? null : extra.email,
      mobile: row.contactNumber,
      position: row.position,
      department: row.department,
      totalExperienceYears: fullRecord ? extra.exp : null,
      source: scope.restricted || !fullRecord ? null : extra.source,
    },
  };
}
