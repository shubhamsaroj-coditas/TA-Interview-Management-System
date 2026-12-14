import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DateTime } from 'luxon';
import { env } from '../config/env.js';
import type { Db } from '../db/database.js';
import { badRequest, conflict, forbidden, notFound, validationError, type FieldError } from '../errors/AppError.js';
import type { AuthUser } from '../security/auth.js';
import { recordAudit } from '../utils/audit.js';
import { orderBy } from '../utils/pagination.js';
import { getTimezone } from '../utils/time.js';
import { normalizeMobile } from '../validation/common.js';
import { scopeFor } from './dashboardService.js';

/** What a user may see of a candidate: Admin and TA everything, Reception only what check-in needs, Interviewers only their own candidates' work profile. */
export type Level = 'full' | 'reception' | 'interviewer';
export const levelOf = (user: AuthUser): Level =>
  user.roles.some((r) => r === 'ADMIN' || r === 'TA') ? 'full' : user.roles.includes('RECEPTION') ? 'reception' : 'interviewer';

export interface CandidateInput {
  fullName: string;
  email: string;
  mobile: string;
  position: string;
  departmentId?: number | null;
  totalExperienceYears?: number | null;
  source?: string | null;
}

interface Row {
  id: number;
  code: string;
  fullName: string;
  email: string;
  mobile: string;
  position: string;
  departmentId: number | null;
  department: string | null;
  totalExperienceYears: number | null;
  source: string | null;
  resumeName: string | null;
  resumeSize: number | null;
  resumeType: string | null;
  createdAt: string;
  createdBy: string | null;
  interviewCount: number;
}

const SELECT = `
  SELECT c.id, c.candidate_code AS code, c.full_name AS fullName, c.email, c.mobile, c.position, c.department_id AS departmentId, d.name AS department,
         c.total_experience_years AS totalExperienceYears, c.source, c.resume_original_name AS resumeName, c.resume_size_bytes AS resumeSize,
         c.resume_content_type AS resumeType, c.created_at AS createdAt, u.full_name AS createdBy,
         (SELECT COUNT(*) FROM interviews i WHERE i.candidate_id = c.id) AS interviewCount
  FROM candidates c LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN users u ON u.id = c.created_by`;

const resumeOf = (r: Row) => (r.resumeName ? { name: r.resumeName, sizeBytes: r.resumeSize, contentType: r.resumeType } : null);

/** Applies the role's field visibility. Hidden fields are absent from the response, not just blank. */
function present(r: Row, level: Level) {
  if (level === 'reception') return { id: r.id, code: r.code, fullName: r.fullName, mobile: r.mobile, position: r.position, department: r.department };
  if (level === 'interviewer') return { id: r.id, code: r.code, fullName: r.fullName, position: r.position, totalExperienceYears: r.totalExperienceYears, resume: resumeOf(r) };
  return {
    id: r.id, code: r.code, fullName: r.fullName, email: r.email, mobile: r.mobile, position: r.position, departmentId: r.departmentId, department: r.department,
    totalExperienceYears: r.totalExperienceYears, source: r.source, resume: resumeOf(r), createdAt: r.createdAt, createdBy: r.createdBy, interviewCount: r.interviewCount,
  };
}

/** SQL limiting candidates to those the user may see (interviewers: only those with one of their own interviews). */
function visibility(db: Db, user: AuthUser): { sql: string; params: unknown[] } {
  if (levelOf(user) !== 'interviewer') return { sql: '', params: [] };
  const scope = scopeFor(db, user);
  return { sql: ` AND EXISTS (SELECT 1 FROM interviews i WHERE i.candidate_id = c.id${scope.sql})`, params: scope.params };
}

// ------------------------------------------------------------------------------------------ duplicates

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
/** The same normalisation in SQL: trimmed, lower case, runs of spaces collapsed. */
const nk = (col: string) => `lower(trim(replace(replace(replace(${col}, '  ', ' '), '  ', ' '), '  ', ' ')))`;

function exactDuplicateErrors(db: Db, input: Pick<CandidateInput, 'email' | 'mobile'>, excludeId = 0): FieldError[] {
  const errors: FieldError[] = [];
  const byEmail = db.prepare('SELECT candidate_code AS code, full_name AS name FROM candidates WHERE email = ? AND id <> ?').get(input.email, excludeId) as { code: string; name: string } | undefined;
  if (byEmail) errors.push({ field: 'email', message: `A candidate with this email already exists: ${byEmail.name} (${byEmail.code})` });
  const byMobile = db.prepare('SELECT candidate_code AS code, full_name AS name FROM candidates WHERE mobile_normalized = ? AND id <> ?').get(normalizeMobile(input.mobile), excludeId) as { code: string; name: string } | undefined;
  if (byMobile) errors.push({ field: 'mobile', message: `A candidate with this mobile number already exists: ${byMobile.name} (${byMobile.code})` });
  return errors;
}

const dismissed = (a: number, b: number) => (a < b ? [a, b] : [b, a]);

/** Same name, or the same last seven digits of the mobile number: worth a human look (not blocked). */
export function possibleDuplicates(db: Db, id: number) {
  const c = db.prepare('SELECT full_name AS name, mobile_normalized AS mobile FROM candidates WHERE id = ?').get(id) as { name: string; mobile: string } | undefined;
  if (!c) return [];
  const tail = c.mobile.length >= 7 ? c.mobile.slice(-7) : null;
  const rows = db
    .prepare(
      `SELECT c.id, c.candidate_code AS code, c.full_name AS fullName, c.email, c.mobile, c.position,
              (${nk('c.full_name')} = ?) AS sameName, (? IS NOT NULL AND substr(c.mobile_normalized, -7) = ?) AS sameMobileTail
       FROM candidates c
       WHERE c.id <> ? AND (${nk('c.full_name')} = ? OR (? IS NOT NULL AND substr(c.mobile_normalized, -7) = ?))
         AND NOT EXISTS (SELECT 1 FROM candidate_duplicate_dismissals x WHERE x.candidate_a = MIN(c.id, ?) AND x.candidate_b = MAX(c.id, ?))`,
    )
    .all(nameKey(c.name), tail, tail, id, nameKey(c.name), tail, tail, id, id) as Array<Record<string, any>>;
  return rows.map((r) => ({ id: r.id, code: r.code, fullName: r.fullName, email: r.email, mobile: r.mobile, position: r.position, reasons: [r.sameName ? 'Same name' : null, r.sameMobileTail ? 'Similar mobile number' : null].filter(Boolean) as string[] }));
}

/** All unreviewed possible-duplicate pairs, for the review screen. */
export function duplicatePairs(db: Db) {
  const rows = db
    .prepare(
      `SELECT a.id AS aId, a.candidate_code AS aCode, a.full_name AS aName, a.email AS aEmail, a.mobile AS aMobile, a.position AS aPosition,
              b.id AS bId, b.candidate_code AS bCode, b.full_name AS bName, b.email AS bEmail, b.mobile AS bMobile, b.position AS bPosition,
              (${nk('a.full_name')} = ${nk('b.full_name')}) AS sameName,
              (length(a.mobile_normalized) >= 7 AND substr(a.mobile_normalized, -7) = substr(b.mobile_normalized, -7)) AS sameTail
       FROM candidates a JOIN candidates b ON a.id < b.id
       WHERE (${nk('a.full_name')} = ${nk('b.full_name')} OR (length(a.mobile_normalized) >= 7 AND substr(a.mobile_normalized, -7) = substr(b.mobile_normalized, -7)))
         AND NOT EXISTS (SELECT 1 FROM candidate_duplicate_dismissals x WHERE x.candidate_a = a.id AND x.candidate_b = b.id)
       ORDER BY a.id, b.id LIMIT 200`,
    )
    .all() as Array<Record<string, any>>;
  return rows.map((r) => ({
    a: { id: r.aId, code: r.aCode, fullName: r.aName, email: r.aEmail, mobile: r.aMobile, position: r.aPosition },
    b: { id: r.bId, code: r.bCode, fullName: r.bName, email: r.bEmail, mobile: r.bMobile, position: r.bPosition },
    reasons: [r.sameName ? 'Same name' : null, r.sameTail ? 'Similar mobile number' : null].filter(Boolean) as string[],
  }));
}

export function dismissDuplicate(db: Db, user: AuthUser, a: number, b: number): void {
  if (a === b) throw badRequest('Choose two different candidates');
  for (const id of [a, b]) if (!db.prepare('SELECT 1 FROM candidates WHERE id = ?').get(id)) throw notFound('Candidate not found');
  const [lo, hi] = dismissed(a, b);
  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO candidate_duplicate_dismissals (candidate_a, candidate_b, dismissed_by) VALUES (?,?,?)').run(lo, hi, user.id);
    recordAudit(db, { entityType: 'Candidate', entityId: lo, action: 'DUPLICATE_DISMISSED', newValue: `${lo},${hi}`, performedBy: user.id });
  })();
}

/** Moves everything from `sourceId` onto `targetId` and removes the source record. */
export function mergeCandidates(db: Db, user: AuthUser, targetId: number, sourceId: number): void {
  if (targetId === sourceId) throw badRequest('Choose two different candidates');
  const target = db.prepare('SELECT * FROM candidates WHERE id = ?').get(targetId) as Record<string, any> | undefined;
  const source = db.prepare('SELECT * FROM candidates WHERE id = ?').get(sourceId) as Record<string, any> | undefined;
  if (!target || !source) throw notFound('Candidate not found');
  const filesToRemove: string[] = [];
  db.transaction(() => {
    db.prepare('UPDATE interviews SET candidate_id = ? WHERE candidate_id = ?').run(targetId, sourceId);
    // One visit per candidate per day. Where both have one, keep the one that holds the real arrival: the target's, unless
    // only the source's has an entry time (the target's is then an empty "expected" row).
    db.prepare(
      `DELETE FROM candidate_attendance WHERE candidate_id = ? AND entry_time IS NULL
         AND visit_date IN (SELECT visit_date FROM candidate_attendance WHERE candidate_id = ? AND entry_time IS NOT NULL)`,
    ).run(targetId, sourceId);
    db.prepare('DELETE FROM candidate_attendance WHERE candidate_id = ? AND visit_date IN (SELECT visit_date FROM candidate_attendance WHERE candidate_id = ?)').run(sourceId, targetId);
    db.prepare('UPDATE candidate_attendance SET candidate_id = ? WHERE candidate_id = ?').run(targetId, sourceId);
    if (!target['resume_stored_name'] && source['resume_stored_name']) {
      db.prepare('UPDATE candidates SET resume_original_name=?, resume_stored_name=?, resume_content_type=?, resume_size_bytes=? WHERE id = ?')
        .run(source['resume_original_name'], source['resume_stored_name'], source['resume_content_type'], source['resume_size_bytes'], targetId);
    } else if (source['resume_stored_name']) filesToRemove.push(source['resume_stored_name']); // deleted only after the commit
    db.prepare('DELETE FROM candidates WHERE id = ?').run(sourceId);
    recordAudit(db, { entityType: 'Candidate', entityId: targetId, action: 'MERGE', field: 'candidate', oldValue: `${source['candidate_code']} ${source['full_name']}`, newValue: target['candidate_code'], performedBy: user.id });
  })();
  for (const f of filesToRemove) removeFile(f);
}

// ------------------------------------------------------------------------------------------ CRUD

function nextCode(db: Db): string {
  const year = DateTime.now().setZone(getTimezone(db)).year;
  const prefix = `CAN-${year}-`;
  const last = db.prepare(`SELECT MAX(candidate_code) AS c FROM candidates WHERE candidate_code LIKE ?`).get(`${prefix}%`) as { c: string | null };
  const seq = last.c ? Number(last.c.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

function checkDepartment(db: Db, departmentId: number | null | undefined): void {
  if (departmentId == null) return;
  const d = db.prepare('SELECT active FROM departments WHERE id = ?').get(departmentId) as { active: number } | undefined;
  if (!d || !d.active) throw validationError([{ field: 'departmentId', message: 'Choose an active department' }]);
}

export function createCandidate(db: Db, user: AuthUser, input: CandidateInput): number {
  checkDepartment(db, input.departmentId);
  const dup = exactDuplicateErrors(db, input);
  if (dup.length) throw conflict(dup.map((d) => d.message).join(' '), dup);
  return db.transaction(() => {
    const id = Number(
      db
        .prepare(
          `INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position, department_id, total_experience_years, source, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(nextCode(db), input.fullName, input.email, input.mobile, normalizeMobile(input.mobile), input.position, input.departmentId ?? null, input.totalExperienceYears ?? null, input.source ?? null, user.id).lastInsertRowid,
    );
    recordAudit(db, { entityType: 'Candidate', entityId: id, action: 'CREATE', newValue: input.fullName, performedBy: user.id });
    return id;
  })();
}

const FIELD_COLUMNS: Array<[keyof CandidateInput, string]> = [
  ['fullName', 'full_name'], ['email', 'email'], ['mobile', 'mobile'], ['position', 'position'],
  ['departmentId', 'department_id'], ['totalExperienceYears', 'total_experience_years'], ['source', 'source'],
];

export function updateCandidate(db: Db, user: AuthUser, id: number, input: CandidateInput): void {
  const cur = db.prepare('SELECT * FROM candidates WHERE id = ?').get(id) as Record<string, any> | undefined;
  if (!cur) throw notFound('Candidate not found');
  checkDepartment(db, input.departmentId);
  const dup = exactDuplicateErrors(db, input, id);
  if (dup.length) throw conflict(dup.map((d) => d.message).join(' '), dup);
  db.transaction(() => {
    for (const [key, column] of FIELD_COLUMNS) {
      const next = (input[key] ?? null) as unknown;
      const prev = cur[column] ?? null;
      if (next === prev) continue;
      db.prepare(`UPDATE candidates SET ${column} = ? WHERE id = ?`).run(next, id);
      if (key === 'mobile') db.prepare('UPDATE candidates SET mobile_normalized = ? WHERE id = ?').run(normalizeMobile(input.mobile), id);
      recordAudit(db, { entityType: 'Candidate', entityId: id, action: 'UPDATE', field: key, oldValue: prev, newValue: next, performedBy: user.id });
    }
  })();
}

export function getCandidate(db: Db, user: AuthUser, id: number) {
  const vis = visibility(db, user);
  const row = db.prepare(`${SELECT} WHERE c.id = ?${vis.sql}`).get(id, ...vis.params) as Row | undefined;
  if (!row) throw notFound('Candidate not found');
  const level = levelOf(user);
  const base = present(row, level);
  return level === 'full' ? { ...base, possibleDuplicates: possibleDuplicates(db, id) } : base;
}

export interface CandidateFilters {
  q?: string;
  position?: string;
  departmentId?: number;
  source?: string;
  minExperience?: number;
  maxExperience?: number;
  page: number;
  size: number;
  sort?: string;
}

const SORTABLE = { fullName: 'c.full_name', code: 'c.candidate_code', position: 'c.position', department: 'd.name', totalExperienceYears: 'c.total_experience_years', createdAt: 'c.created_at', id: 'c.id' };

export function listCandidates(db: Db, user: AuthUser, f: CandidateFilters) {
  const level = levelOf(user);
  const vis = visibility(db, user);
  const where = ['1 = 1'];
  const params: unknown[] = [];
  if (f.q) {
    // Search only fields the role may see, so a search cannot be used to probe hidden data.
    const cols = level === 'full' ? ['c.full_name', 'c.candidate_code', 'c.email', 'c.mobile'] : level === 'reception' ? ['c.full_name', 'c.candidate_code', 'c.mobile'] : ['c.full_name', 'c.candidate_code'];
    where.push(`(${cols.map((c) => `${c} LIKE ?`).join(' OR ')})`);
    params.push(...cols.map(() => `%${f.q}%`));
  }
  if (f.position) { where.push('c.position LIKE ?'); params.push(`%${f.position}%`); }
  if (f.departmentId) { where.push('c.department_id = ?'); params.push(f.departmentId); }
  if (f.source && level === 'full') { where.push('c.source = ?'); params.push(f.source); }
  if (f.minExperience !== undefined && level !== 'reception') { where.push('c.total_experience_years >= ?'); params.push(f.minExperience); }
  if (f.maxExperience !== undefined && level !== 'reception') { where.push('c.total_experience_years <= ?'); params.push(f.maxExperience); }
  const clause = `WHERE ${where.join(' AND ')}${vis.sql}`;
  const all = [...params, ...vis.params];
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM candidates c LEFT JOIN departments d ON d.id = c.department_id ${clause}`).get(...all) as { n: number }).n;
  const rows = db.prepare(`${SELECT} ${clause} ORDER BY ${orderBy(f.sort, SORTABLE, { field: 'fullName', dir: 'ASC' })} LIMIT ? OFFSET ?`).all(...all, f.size, (f.page - 1) * f.size) as Row[];
  return { rows: rows.map((r) => present(r, level)), total };
}

/** Interview rounds of a candidate, in order. Interviewers see only their own interviews of that candidate. */
export function candidateInterviews(db: Db, user: AuthUser, id: number) {
  if (levelOf(user) === 'reception') throw forbidden();
  getCandidate(db, user, id); // 404 if it does not exist or may not be seen
  const scope = scopeFor(db, user);
  return db
    .prepare(
      `SELECT i.id, i.round_name AS round, i.scheduled_start AS start, i.scheduled_end AS end, i.mode, i.status, iv.name AS interviewerName
       FROM interviews i LEFT JOIN interviewers iv ON iv.id = i.interviewer_id
       WHERE i.candidate_id = ?${scope.sql} ORDER BY i.scheduled_start, i.id`,
    )
    .all(id, ...scope.params);
}

// ------------------------------------------------------------------------------------------ resumes

export const RESUME_TYPES = {
  pdf: { contentType: 'application/pdf', exts: ['.pdf'] },
  doc: { contentType: 'application/msword', exts: ['.doc'] },
  docx: { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', exts: ['.docx'] },
} as const;
type ResumeKind = keyof typeof RESUME_TYPES;

/** Identifies the file by its content, so a renamed executable is not accepted as a PDF. */
export function detectResume(buf: Buffer): ResumeKind | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return 'doc';
  if (buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && buf.includes('word/')) return 'docx';
  return null;
}

const safeName = (name: string, fallbackExt: string): string => {
  const base = path.basename(name.replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '').trim().slice(0, 120);
  return base || `resume${fallbackExt}`;
};

const resolveStored = (stored: string): string => {
  if (!/^[0-9a-f-]{36}\.(pdf|doc|docx)$/.test(stored)) throw notFound('File not found');
  return path.resolve(env.uploadDir, stored);
};
function removeFile(stored: string | null | undefined): void {
  if (!stored) return;
  try { fs.rmSync(resolveStored(stored), { force: true }); } catch { /* already gone */ }
}

/** Empties the upload folder. The database is in memory, so files from a previous run belong to nobody. */
export function purgeUploads(): void {
  fs.rmSync(path.resolve(env.uploadDir), { recursive: true, force: true });
}

export function saveResume(db: Db, user: AuthUser, id: number, originalName: string, data: Buffer) {
  const cur = db.prepare('SELECT resume_stored_name AS stored FROM candidates WHERE id = ?').get(id) as { stored: string | null } | undefined;
  if (!cur) throw notFound('Candidate not found');
  if (data.length === 0) throw validationError([{ field: 'file', message: 'The file is empty' }]);
  if (data.length > env.maxResumeBytes) throw new TooLarge();
  const kind = detectResume(data);
  const ext = path.extname(originalName).toLowerCase();
  if (!kind) throw validationError([{ field: 'file', message: 'Only PDF, DOC and DOCX resumes are accepted, and the file content must match' }]);
  if (!(RESUME_TYPES[kind].exts as readonly string[]).includes(ext)) throw validationError([{ field: 'file', message: `The file extension does not match its content (${kind.toUpperCase()})` }]);

  const stored = `${randomUUID()}${ext}`;
  fs.mkdirSync(path.resolve(env.uploadDir), { recursive: true });
  fs.writeFileSync(resolveStored(stored), data, { flag: 'wx' });
  const name = safeName(originalName, ext);
  try {
    db.transaction(() => {
      db.prepare('UPDATE candidates SET resume_original_name=?, resume_stored_name=?, resume_content_type=?, resume_size_bytes=? WHERE id = ?').run(name, stored, RESUME_TYPES[kind].contentType, data.length, id);
      recordAudit(db, { entityType: 'Candidate', entityId: id, action: cur.stored ? 'RESUME_REPLACED' : 'RESUME_UPLOADED', field: 'resume', newValue: name, performedBy: user.id });
    })();
  } catch (e) {
    removeFile(stored);
    throw e;
  }
  removeFile(cur.stored); // replaced: the old file is not kept
  return { name, sizeBytes: data.length, contentType: RESUME_TYPES[kind].contentType };
}

class TooLarge extends Error {
  status = 413;
  type = 'entity.too.large';
}

/** Returns the file for download if the user may see this candidate's resume. */
export function resumeForDownload(db: Db, user: AuthUser, id: number) {
  if (levelOf(user) === 'reception') throw forbidden('You do not have access to resumes');
  const vis = visibility(db, user);
  const row = db.prepare(`SELECT c.resume_original_name AS name, c.resume_stored_name AS stored, c.resume_content_type AS type FROM candidates c WHERE c.id = ?${vis.sql}`).get(id, ...vis.params) as
    | { name: string | null; stored: string | null; type: string | null } | undefined;
  if (!row) throw notFound('Candidate not found');
  if (!row.stored || !row.name) throw notFound('This candidate has no resume');
  const file = resolveStored(row.stored);
  if (!fs.existsSync(file)) throw notFound('The resume file is no longer available');
  recordAudit(db, { entityType: 'Candidate', entityId: id, action: 'RESUME_DOWNLOADED', performedBy: user.id });
  return { file, name: row.name, contentType: row.type ?? 'application/octet-stream' };
}
