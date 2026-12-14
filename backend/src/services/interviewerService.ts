import type { Db } from '../db/database.js';
import { conflict, forbidden, notFound, validationError, type FieldError } from '../errors/AppError.js';
import type { AuthUser } from '../security/auth.js';
import { recordAudit } from '../utils/audit.js';
import { orderBy } from '../utils/pagination.js';
import { normalizeMobile } from '../validation/common.js';
import { availability } from './schedulingService.js';

export interface InterviewerInput {
  employeeId: string;
  name: string;
  email: string;
  contact?: string | null;
  departmentId?: number | null;
  designation?: string | null;
  skills: string[];
  userId?: number | null;
}

interface Row {
  id: number; employeeId: string; name: string; email: string; contact: string | null; departmentId: number | null; department: string | null;
  designation: string | null; skills: string | null; status: 'ACTIVE' | 'INACTIVE'; userId: number | null; userEmail: string | null; upcomingCount: number;
}

const FUTURE = `i.status = 'SCHEDULED' AND i.scheduled_start >= ?`;
const involves = `(i.interviewer_id = iv.id OR EXISTS (SELECT 1 FROM interview_panel_members pm WHERE pm.interview_id = i.id AND pm.interviewer_id = iv.id))`;

const SELECT = `
  SELECT iv.id, iv.employee_id AS employeeId, iv.name, iv.email, iv.contact, iv.department_id AS departmentId, d.name AS department, iv.designation, iv.skills,
         iv.status, iv.user_id AS userId, u.email AS userEmail,
         (SELECT COUNT(*) FROM interviews i WHERE ${involves} AND ${FUTURE}) AS upcomingCount
  FROM interviewers iv LEFT JOIN departments d ON d.id = iv.department_id LEFT JOIN users u ON u.id = iv.user_id`;

const shape = (r: Row) => ({ ...r, skills: r.skills ? r.skills.split(',') : [] });

/** Trims, drops blanks and repeats (ignoring case). Stored comma separated, so commas cannot be inside a skill. */
export const cleanSkills = (skills: string[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of skills.map((x) => x.trim()).filter(Boolean)) {
    if (!seen.has(s.toLowerCase())) { seen.add(s.toLowerCase()); out.push(s); }
  }
  return out;
};

/** The interviewer record linked to this login, if any. */
export const ownInterviewerId = (db: Db, user: AuthUser): number | null =>
  (db.prepare('SELECT id FROM interviewers WHERE user_id = ?').get(user.id) as { id: number } | undefined)?.id ?? null;

/** Admin and TA can see any interviewer; an interviewer only their own record. */
export function assertCanView(db: Db, user: AuthUser, id: number): void {
  if (user.roles.some((r) => r === 'ADMIN' || r === 'TA')) return;
  if (ownInterviewerId(db, user) !== id) throw forbidden('You can only view your own interviewer record');
}

function uniqueErrors(db: Db, input: InterviewerInput, excludeId = 0): FieldError[] {
  const errors: FieldError[] = [];
  const e = db.prepare('SELECT name FROM interviewers WHERE employee_id = ? COLLATE NOCASE AND id <> ?').get(input.employeeId, excludeId) as { name: string } | undefined;
  if (e) errors.push({ field: 'employeeId', message: `Employee ID is already used by ${e.name}` });
  const m = db.prepare('SELECT name FROM interviewers WHERE email = ? AND id <> ?').get(input.email, excludeId) as { name: string } | undefined;
  if (m) errors.push({ field: 'email', message: `Email is already used by ${m.name}` });
  return errors;
}

function checkRefs(db: Db, input: InterviewerInput, excludeId = 0): void {
  const errors: FieldError[] = [];
  if (input.departmentId != null) {
    const d = db.prepare('SELECT active FROM departments WHERE id = ?').get(input.departmentId) as { active: number } | undefined;
    if (!d || !d.active) errors.push({ field: 'departmentId', message: 'Choose an active department' });
  }
  if (input.userId != null) {
    const u = db.prepare(`SELECT u.active, EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name = 'INTERVIEWER') AS isInterviewer FROM users u WHERE u.id = ?`).get(input.userId) as { active: number; isInterviewer: number } | undefined;
    const taken = db.prepare('SELECT name FROM interviewers WHERE user_id = ? AND id <> ?').get(input.userId, excludeId) as { name: string } | undefined;
    if (!u) errors.push({ field: 'userId', message: 'User account not found' });
    else if (!u.active) errors.push({ field: 'userId', message: 'That user account is inactive' });
    else if (!u.isInterviewer) errors.push({ field: 'userId', message: 'That user does not have the Interviewer role' });
    else if (taken) errors.push({ field: 'userId', message: `That user is already linked to ${taken.name}` });
  }
  if (errors.length) throw validationError(errors);
}

export function linkableUsers(db: Db, currentInterviewerId?: number) {
  return db.prepare(
    `SELECT u.id, u.full_name AS fullName, u.email FROM users u
     WHERE u.active = 1 AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name = 'INTERVIEWER')
       AND NOT EXISTS (SELECT 1 FROM interviewers iv WHERE iv.user_id = u.id AND iv.id <> ?) ORDER BY u.full_name`,
  ).all(currentInterviewerId ?? 0);
}

export function createInterviewer(db: Db, user: AuthUser, input: InterviewerInput): number {
  if (input.userId != null && !user.roles.includes('ADMIN')) throw forbidden('Only an Admin can link a user account');
  const dup = uniqueErrors(db, input);
  if (dup.length) throw conflict(dup.map((d) => d.message).join('. '), dup);
  checkRefs(db, input);
  return db.transaction(() => {
    const id = Number(db.prepare(
      `INSERT INTO interviewers (employee_id, user_id, name, email, contact, department_id, designation, skills) VALUES (?,?,?,?,?,?,?,?)`,
    ).run(input.employeeId, input.userId ?? null, input.name, input.email, input.contact ?? null, input.departmentId ?? null, input.designation ?? null, input.skills.join(',') || null).lastInsertRowid);
    recordAudit(db, { entityType: 'Interviewer', entityId: id, action: 'CREATE', newValue: `${input.employeeId} ${input.name}`, performedBy: user.id });
    return id;
  })();
}

const COLUMNS: Array<[keyof InterviewerInput, string]> = [
  ['employeeId', 'employee_id'], ['name', 'name'], ['email', 'email'], ['contact', 'contact'], ['departmentId', 'department_id'],
  ['designation', 'designation'], ['skills', 'skills'], ['userId', 'user_id'],
];

export function updateInterviewer(db: Db, user: AuthUser, id: number, input: InterviewerInput): void {
  const cur = db.prepare('SELECT * FROM interviewers WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!cur) throw notFound('Interviewer not found');
  if ((input.userId ?? null) !== (cur['user_id'] ?? null) && !user.roles.includes('ADMIN')) throw forbidden('Only an Admin can change the linked user account');
  const dup = uniqueErrors(db, input, id);
  if (dup.length) throw conflict(dup.map((d) => d.message).join('. '), dup);
  checkRefs(db, input, id);
  db.transaction(() => {
    for (const [key, column] of COLUMNS) {
      const next = key === 'skills' ? input.skills.join(',') || null : ((input[key] ?? null) as unknown);
      const prev = cur[column] ?? null;
      if (next === prev) continue;
      db.prepare(`UPDATE interviewers SET ${column} = ? WHERE id = ?`).run(next, id);
      recordAudit(db, { entityType: 'Interviewer', entityId: id, action: 'UPDATE', field: key, oldValue: prev, newValue: next, performedBy: user.id });
    }
  })();
}

export function getInterviewer(db: Db, id: number) {
  const row = db.prepare(`${SELECT} WHERE iv.id = ?`).get(new Date().toISOString(), id) as Row | undefined;
  if (!row) throw notFound('Interviewer not found');
  return shape(row);
}

export interface InterviewerFilters { q?: string; status?: 'ACTIVE' | 'INACTIVE'; departmentId?: number; skill?: string; page: number; size: number; sort?: string }
const SORTABLE = { name: 'iv.name', employeeId: 'iv.employee_id', department: 'd.name', designation: 'iv.designation', status: 'iv.status', id: 'iv.id' };

export function listInterviewers(db: Db, f: InterviewerFilters) {
  const where = ['1 = 1'];
  const params: unknown[] = [];
  if (f.q) { where.push('(iv.name LIKE ? OR iv.employee_id LIKE ? OR iv.email LIKE ? OR iv.designation LIKE ?)'); params.push(...Array(4).fill(`%${f.q}%`)); }
  if (f.status) { where.push('iv.status = ?'); params.push(f.status); }
  if (f.departmentId) { where.push('iv.department_id = ?'); params.push(f.departmentId); }
  if (f.skill) { where.push(`(',' || lower(COALESCE(iv.skills, '')) || ',') LIKE ?`); params.push(`%,${f.skill.trim().toLowerCase().replace(/[%_]/g, '')},%`); }
  const clause = `WHERE ${where.join(' AND ')}`;
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM interviewers iv LEFT JOIN departments d ON d.id = iv.department_id ${clause}`).get(...params) as { n: number }).n;
  const rows = db.prepare(`${SELECT} ${clause} ORDER BY ${orderBy(f.sort, SORTABLE, { field: 'name', dir: 'ASC' })} LIMIT ? OFFSET ?`)
    .all(new Date().toISOString(), ...params, f.size, (f.page - 1) * f.size) as Row[];
  return { rows: rows.map(shape), total };
}

/** All skills in use, for the filter. */
export function allSkills(db: Db): string[] {
  const set = new Map<string, string>();
  for (const r of db.prepare('SELECT skills FROM interviewers WHERE skills IS NOT NULL').all() as Array<{ skills: string }>) {
    for (const s of r.skills.split(',')) if (!set.has(s.toLowerCase())) set.set(s.toLowerCase(), s);
  }
  return [...set.values()].sort((a, b) => a.localeCompare(b));
}

type InterviewItem = { id: number; round: string; start: string | null; end: string | null; status: string; mode: string | null; candidateName: string; role: 'LEAD' | 'PANEL' };

/** Rounds this person leads or sits on. `upcoming` = still scheduled from now; `completed` = finished interviews, newest first. */
export function interviewsOf(db: Db, id: number, kind: 'upcoming' | 'completed', page: number, size: number, now: Date = new Date()) {
  if (!db.prepare('SELECT 1 FROM interviewers WHERE id = ?').get(id)) throw notFound('Interviewer not found');
  const cond = kind === 'upcoming' ? `i.status = 'SCHEDULED' AND i.scheduled_start >= ?` : `i.status = 'COMPLETED' AND ? IS NOT NULL`;
  const arg = kind === 'upcoming' ? now.toISOString() : '1';
  const base = `FROM interviews i JOIN candidates c ON c.id = i.candidate_id
     WHERE ${cond} AND (i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members pm WHERE pm.interview_id = i.id AND pm.interviewer_id = ?))`;
  const total = (db.prepare(`SELECT COUNT(*) AS n ${base}`).get(arg, id, id) as { n: number }).n;
  const rows = db.prepare(
    `SELECT i.id, i.round_name AS round, i.scheduled_start AS start, i.scheduled_end AS end, i.status, i.mode, c.full_name AS candidateName,
            CASE WHEN i.interviewer_id = ? THEN 'LEAD' ELSE 'PANEL' END AS role ${base}
     ORDER BY i.scheduled_start ${kind === 'upcoming' ? 'ASC' : 'DESC'}, i.id LIMIT ? OFFSET ?`,
  ).all(id, arg, id, id, size, (page - 1) * size) as InterviewItem[];
  return { rows, total };
}

/**
 * Activate or deactivate. Deactivating someone with upcoming interviews needs `acknowledge`: they keep those interviews
 * (TA reschedules them), but cannot be given new ones. The 409 lists what is affected.
 */
export function setInterviewerStatus(db: Db, user: AuthUser, id: number, active: boolean, acknowledge: boolean, now: Date = new Date()) {
  const cur = db.prepare('SELECT status FROM interviewers WHERE id = ?').get(id) as { status: string } | undefined;
  if (!cur) throw notFound('Interviewer not found');
  const next = active ? 'ACTIVE' : 'INACTIVE';
  if (cur.status === next) return getInterviewer(db, id);
  if (!active) {
    const upcoming = interviewsOf(db, id, 'upcoming', 1, 5, now);
    if (upcoming.total > 0 && !acknowledge) {
      throw conflict(`This interviewer has ${upcoming.total} upcoming interview${upcoming.total === 1 ? '' : 's'}. They stay assigned until rescheduled. Confirm to deactivate anyway.`,
        upcoming.rows.map((r) => ({ field: 'upcoming', message: `${r.round} with ${r.candidateName}` })));
    }
  }
  db.transaction(() => {
    db.prepare('UPDATE interviewers SET status = ? WHERE id = ?').run(next, id);
    recordAudit(db, { entityType: 'Interviewer', entityId: id, action: active ? 'ACTIVATE' : 'DEACTIVATE', field: 'status', oldValue: cur.status, newValue: next, performedBy: user.id });
  })();
  return getInterviewer(db, id);
}

export { availability, normalizeMobile };
