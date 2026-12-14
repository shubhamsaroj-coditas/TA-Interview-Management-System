import type { Db } from '../db/database.js';
import { conflict, forbidden, validationError } from '../errors/AppError.js';
import type { AuthUser } from '../security/auth.js';
import { candidateArrived } from './notificationService.js';
import { recordAudit } from '../utils/audit.js';
import { orderBy } from '../utils/pagination.js';
import { getSetting, getTimezone, localDayRange, dayRangeOfDate } from '../utils/time.js';
import { normalizeMobile } from '../validation/common.js';
import { createCandidate } from './candidateService.js';
import { createInterview } from './schedulingService.js';
import { checkIn, refreshVisits } from './trackingService.js';

/** Admin can always register walk-ins; Reception only while the setting allows it. */
export function canAddWalkIn(db: Db, user: AuthUser): boolean {
  if (user.roles.includes('ADMIN')) return true;
  return user.roles.includes('RECEPTION') && getSetting(db, 'reception_can_add_walkins') === 'true';
}

export interface WalkInInput {
  fullName: string;
  email: string;
  mobile: string;
  position: string;
  departmentId?: number | null;
  interviewerId?: number | null;
  panelIds: number[];
  round?: string | null;
  notes?: string | null;
}

interface Match { id: number; code: string; fullName: string; position: string }

/** The existing candidate this email or mobile number belongs to. Two different people matching is a data problem, not a guess. */
export function findExisting(db: Db, email: string, mobile: string): Match | null {
  const sel = 'SELECT id, candidate_code AS code, full_name AS fullName, position FROM candidates WHERE';
  const byEmail = db.prepare(`${sel} email = ?`).get(email) as Match | undefined;
  const byMobile = db.prepare(`${sel} mobile_normalized = ?`).get(normalizeMobile(mobile)) as Match | undefined;
  if (byEmail && byMobile && byEmail.id !== byMobile.id) {
    throw conflict(`The email belongs to ${byEmail.fullName} (${byEmail.code}) but the mobile number belongs to ${byMobile.fullName} (${byMobile.code}). Check the details or ask an Admin to merge the records.`, [
      { field: 'email', message: `Belongs to ${byEmail.code}` },
      { field: 'mobile', message: `Belongs to ${byMobile.code}` },
    ]);
  }
  return byEmail ?? byMobile ?? null;
}

const ceilTo5 = (ms: number) => Math.ceil(ms / 300_000) * 300_000;

/**
 * Registers someone who arrived without an appointment: finds or creates the candidate, records arrival now (status Arrived),
 * and, if an interviewer is given, books a round starting in the next few minutes with the normal conflict checks.
 * All or nothing: a conflict leaves no candidate, visit or interview behind.
 */
export function registerWalkIn(db: Db, user: AuthUser, input: WalkInInput, now: Date = new Date()) {
  if (!canAddWalkIn(db, user)) throw forbidden('You are not allowed to register walk-in candidates');
  if (input.panelIds.length && !input.interviewerId) throw validationError([{ field: 'interviewerId', message: 'Choose the interviewer before adding panel members' }]);

  return db.transaction(() => {
    const existing = findExisting(db, input.email, input.mobile);
    const candidateId = existing ? existing.id : createCandidate(db, user, { fullName: input.fullName, email: input.email, mobile: input.mobile, position: input.position, departmentId: input.departmentId ?? null, totalExperienceYears: null, source: 'Walk-in' });

    const date = localDayRange(getTimezone(db), now).date;
    const visit = db.prepare('SELECT id, entry_time, visit_status FROM candidate_attendance WHERE candidate_id = ? AND visit_date = ?').get(candidateId, date) as { id: number; entry_time: string | null; visit_status: string } | undefined;
    if (visit?.entry_time) throw conflict('This candidate is already checked in today', [{ field: 'email', message: 'Already checked in today' }]);

    let wasExpected = false;
    if (visit) {
      // Had an appointment today and just had not been checked in yet: arrival is recorded on that visit, no second visit.
      wasExpected = true;
      checkIn(db, user, visit.id, now);
    } else {
      db.prepare(`INSERT INTO candidate_attendance (candidate_id, visit_date, entry_time, visit_status, is_walk_in, added_by) VALUES (?,?,?, 'ARRIVED', 1, ?)`).run(candidateId, date, now.toISOString(), user.id);
      candidateArrived(db, candidateId, user.id);
    }

    let interviewId: number | null = null;
    if (input.interviewerId) {
      const start = new Date(ceilTo5(now.getTime() + 5 * 60_000)).toISOString();
      interviewId = createInterview(db, user, {
        candidateId, round: input.round?.trim() || 'Walk-in Round', interviewerId: input.interviewerId, panelIds: input.panelIds,
        start, durationMin: 60, mode: 'OFFLINE', notes: input.notes ?? null,
      }, now);
      db.prepare('UPDATE interviews SET is_walk_in = 1 WHERE id = ?').run(interviewId);
    }
    const visitId = (db.prepare('SELECT id FROM candidate_attendance WHERE candidate_id = ? AND visit_date = ?').get(candidateId, date) as { id: number }).id;
    recordAudit(db, { entityType: 'Visit', entityId: visitId, action: 'WALK_IN', field: 'candidate', newValue: String(candidateId), reason: input.notes ?? undefined, performedBy: user.id });

    const cand = db.prepare('SELECT candidate_code AS code, full_name AS fullName FROM candidates WHERE id = ?').get(candidateId) as { code: string; fullName: string };
    return { visitId, interviewId, candidate: { id: candidateId, code: cand.code, fullName: cand.fullName, existing: !!existing }, wasExpected, arrivedAt: now.toISOString(), status: 'ARRIVED' as const };
  })();
}

export interface WalkInFilters { from?: string; to?: string; q?: string; page: number; size: number; sort?: string }

const SORTABLE = { arrivalTime: 'a.entry_time', candidateName: 'c.full_name', position: 'c.position', status: 'a.visit_status', date: 'a.visit_date' };

export function listWalkIns(db: Db, f: WalkInFilters, now: Date = new Date()) {
  const today = localDayRange(getTimezone(db), now).date;
  const from = f.from ?? f.to ?? today;
  const to = f.to ?? f.from ?? today;
  // Bring today's visit statuses (Waiting etc.) up to date before reading them.
  if (from <= today && today <= to) refreshVisits(db, today, now);
  const where = ['a.is_walk_in = 1', 'a.visit_date >= ?', 'a.visit_date <= ?'];
  const params: unknown[] = [from, to];
  if (f.q) { where.push('(c.full_name LIKE ? OR c.candidate_code LIKE ? OR c.mobile LIKE ?)'); params.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`); }
  const clause = `WHERE ${where.join(' AND ')}`;
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM candidate_attendance a JOIN candidates c ON c.id = a.candidate_id ${clause}`).get(...params) as { n: number }).n;
  const rows = db
    .prepare(
      `SELECT a.id AS visitId, a.visit_date AS date, a.entry_time AS arrivalTime, a.visit_status AS status, c.id AS candidateId, c.candidate_code AS candidateCode,
              c.full_name AS candidateName, c.mobile AS contactNumber, c.position, d.name AS department, u.full_name AS addedBy
       FROM candidate_attendance a JOIN candidates c ON c.id = a.candidate_id
       LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN users u ON u.id = a.added_by
       ${clause} ORDER BY ${orderBy(f.sort, SORTABLE, { field: 'arrivalTime', dir: 'DESC' })} LIMIT ? OFFSET ?`,
    )
    .all(...params, f.size, (f.page - 1) * f.size) as Array<Record<string, any>>;
  const tz = getTimezone(db);
  const content = rows.map((r) => {
    const range = dayRangeOfDate(tz, r['date']);
    return { ...r, ...dayInterviews(db, r['candidateId'], range.startUtc, range.endUtc) };
  });
  return { content, total };
}

/** The visit day's interviews of a candidate: how many, and who leads the first. */
function dayInterviews(db: Db, candidateId: number, startUtc: string, endUtc: string) {
  const r = db.prepare(
    `SELECT COUNT(*) AS interviewCount, (SELECT iv.name FROM interviews i2 JOIN interviewers iv ON iv.id = i2.interviewer_id WHERE i2.candidate_id = ? AND i2.status <> 'CANCELLED' AND i2.scheduled_start >= ? AND i2.scheduled_start < ? ORDER BY i2.scheduled_start LIMIT 1) AS interviewerName
     FROM interviews i WHERE i.candidate_id = ? AND i.status <> 'CANCELLED' AND i.scheduled_start >= ? AND i.scheduled_start < ?`,
  ).get(candidateId, startUtc, endUtc, candidateId, startUtc, endUtc) as { interviewCount: number; interviewerName: string | null };
  return r;
}
