import { getCandidate } from './candidateService.js';
import type { Db } from '../db/database.js';
import { conflict, forbidden, notFound } from '../errors/AppError.js';
import type { AuthUser } from '../security/auth.js';
import { recordAudit } from '../utils/audit.js';
import { orderBy } from '../utils/pagination.js';
import { localDayRange, getTimezone, dayRangeOfDate } from '../utils/time.js';

export type Recommendation = 'SELECTED' | 'REJECTED' | 'ON_HOLD' | 'NEXT_ROUND';

export interface FeedbackInput {
  interviewId: number;
  technicalRating: number;
  communicationRating: number;
  problemSolvingRating: number;
  overallRating: number;
  comments?: string | null;
  recommendation: Recommendation;
}

const isStaff = (u: AuthUser) => u.roles.some((r) => r === 'ADMIN' || r === 'TA');

/** The interviewer record linked to this login (null if none). */
const meOf = (db: Db, u: AuthUser): number | null => (db.prepare('SELECT id FROM interviewers WHERE user_id = ?').get(u.id) as { id: number } | undefined)?.id ?? null;

const onInterview = (db: Db, interviewId: number, interviewerId: number): boolean =>
  !!db.prepare(
    `SELECT 1 FROM interviews i WHERE i.id = ? AND (i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members pm WHERE pm.interview_id = i.id AND pm.interviewer_id = ?))`,
  ).get(interviewId, interviewerId, interviewerId);

const SELECT = `
  SELECT f.id, f.interview_id AS interviewId, i.candidate_id AS candidateId, c.candidate_code AS candidateCode, c.full_name AS candidateName, i.round_name AS round,
         i.scheduled_start AS interviewStart, f.interviewer_id AS interviewerId, iv.name AS interviewerName,
         f.technical_rating AS technicalRating, f.communication_rating AS communicationRating, f.problem_solving_rating AS problemSolvingRating,
         f.overall_rating AS overallRating, f.comments, f.recommendation, f.submitted_at AS submittedAt
  FROM interview_feedback f JOIN interviews i ON i.id = f.interview_id JOIN candidates c ON c.id = i.candidate_id JOIN interviewers iv ON iv.id = f.interviewer_id`;

/**
 * Who sees which feedback. Admin and TA: all. An interviewer: only rows they wrote (never another panelist's), whatever the filters.
 * Reception: nothing (the route refuses them; here a user with no interviewer record gets an empty scope too).
 */
function scope(db: Db, user: AuthUser): { sql: string; params: unknown[] } {
  if (isStaff(user)) return { sql: '', params: [] };
  const me = meOf(db, user);
  return me ? { sql: ' AND f.interviewer_id = ?', params: [me] } : { sql: ' AND 1 = 0', params: [] };
}

/** Feedback can be given once an interview is completed, by the lead interviewer or a panel member, once each. */
export function submitFeedback(db: Db, user: AuthUser, input: FeedbackInput, now: Date = new Date()) {
  const me = meOf(db, user);
  const interview = db.prepare('SELECT id, status FROM interviews WHERE id = ?').get(input.interviewId) as { id: number; status: string } | undefined;
  if (!interview) throw notFound('Interview not found');
  if (!me || !onInterview(db, interview.id, me)) throw forbidden('Only the interviewer or a panel member of this interview can give feedback');
  if (interview.status !== 'COMPLETED') throw conflict('Feedback can be given once the interview is completed');
  if (db.prepare('SELECT 1 FROM interview_feedback WHERE interview_id = ? AND interviewer_id = ?').get(interview.id, me)) {
    throw conflict('You have already submitted feedback for this interview');
  }
  return db.transaction(() => {
    const id = Number(
      db.prepare(
        `INSERT INTO interview_feedback (interview_id, interviewer_id, technical_rating, communication_rating, problem_solving_rating, overall_rating, comments, recommendation, submitted_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      ).run(interview.id, me, input.technicalRating, input.communicationRating, input.problemSolvingRating, input.overallRating, input.comments || null, input.recommendation, now.toISOString()).lastInsertRowid,
    );
    recordAudit(db, { entityType: 'Feedback', entityId: id, action: 'SUBMIT', field: 'recommendation', newValue: input.recommendation, performedBy: user.id });
    return feedbackById(db, user, id);
  })();
}

export function feedbackById(db: Db, user: AuthUser, id: number) {
  const sc = scope(db, user);
  const row = db.prepare(`${SELECT} WHERE f.id = ?${sc.sql}`).get(id, ...sc.params);
  if (!row) throw notFound('Feedback not found');
  return row;
}

export interface FeedbackFilters { q?: string; recommendation?: Recommendation; candidateId?: number; interviewId?: number; from?: string; to?: string; page: number; size: number; sort?: string }
const SORTABLE = { submittedAt: 'f.submitted_at', candidateName: 'c.full_name', round: 'i.round_name', interviewerName: 'iv.name', overallRating: 'f.overall_rating', recommendation: 'f.recommendation' };

export function listFeedback(db: Db, user: AuthUser, f: FeedbackFilters) {
  const sc = scope(db, user);
  const where = ['1 = 1'];
  const params: unknown[] = [];
  if (f.q) { where.push('(c.full_name LIKE ? OR c.candidate_code LIKE ? OR iv.name LIKE ?)'); params.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`); }
  if (f.recommendation) { where.push('f.recommendation = ?'); params.push(f.recommendation); }
  if (f.candidateId) { where.push('i.candidate_id = ?'); params.push(f.candidateId); }
  if (f.interviewId) { where.push('f.interview_id = ?'); params.push(f.interviewId); }
  const tz = getTimezone(db);
  if (f.from) { where.push('f.submitted_at >= ?'); params.push(dayRangeOfDate(tz, f.from).startUtc); }
  if (f.to) { where.push('f.submitted_at < ?'); params.push(dayRangeOfDate(tz, f.to).endUtc); }
  const clause = `WHERE ${where.join(' AND ')}${sc.sql}`;
  const all = [...params, ...sc.params];
  const from = 'FROM interview_feedback f JOIN interviews i ON i.id = f.interview_id JOIN candidates c ON c.id = i.candidate_id JOIN interviewers iv ON iv.id = f.interviewer_id';
  const total = (db.prepare(`SELECT COUNT(*) AS n ${from} ${clause}`).get(...all) as { n: number }).n;
  const rows = db.prepare(`${SELECT} ${clause} ORDER BY ${orderBy(f.sort, SORTABLE, { field: 'submittedAt', dir: 'DESC' })} LIMIT ? OFFSET ?`).all(...all, f.size, (f.page - 1) * f.size);
  return { rows, total };
}

/** Every piece of feedback on one interview. Staff see all; an interviewer on it sees only their own; anyone else is refused. */
export function feedbackForInterview(db: Db, user: AuthUser, interviewId: number) {
  const interview = db.prepare('SELECT i.id, i.round_name AS round, i.status, c.full_name AS candidateName FROM interviews i JOIN candidates c ON c.id = i.candidate_id WHERE i.id = ?').get(interviewId) as
    | { id: number; round: string; status: string; candidateName: string } | undefined;
  if (!interview) throw notFound('Interview not found');
  if (!isStaff(user)) {
    const me = meOf(db, user);
    if (!me || !onInterview(db, interviewId, me)) throw forbidden('You were not part of this interview');
  }
  const sc = scope(db, user);
  const items = db.prepare(`${SELECT} WHERE f.interview_id = ?${sc.sql} ORDER BY f.submitted_at`).all(interviewId, ...sc.params);
  return { interview, canSubmit: canSubmit(db, user, interview), items };
}

function canSubmit(db: Db, user: AuthUser, interview: { id: number; status: string }): boolean {
  const me = meOf(db, user);
  return !!me && interview.status === 'COMPLETED' && onInterview(db, interview.id, me) && !db.prepare('SELECT 1 FROM interview_feedback WHERE interview_id = ? AND interviewer_id = ?').get(interview.id, me);
}

/** All feedback for a candidate, grouped by interview round. Staff see everything; an interviewer only their own entries. */
export function feedbackForCandidate(db: Db, user: AuthUser, candidateId: number) {
  getCandidate(db, user, candidateId); // 404 for a missing candidate and for one this user may not see, so ids cannot be probed
  const sc = scope(db, user);
  const items = db.prepare(`${SELECT} WHERE i.candidate_id = ?${sc.sql} ORDER BY i.scheduled_start, i.id, f.submitted_at`).all(candidateId, ...sc.params) as Array<Record<string, any>>;
  const rounds = new Map<number, { interviewId: number; round: string; interviewStart: string | null; feedback: Array<Record<string, any>> }>();
  for (const it of items) {
    if (!rounds.has(it['interviewId'])) rounds.set(it['interviewId'], { interviewId: it['interviewId'], round: it['round'], interviewStart: it['interviewStart'], feedback: [] });
    rounds.get(it['interviewId'])!.feedback.push(it);
  }
  return [...rounds.values()].map((r) => ({
    ...r,
    averageOverall: Math.round((r.feedback.reduce((s, x) => s + x['overallRating'], 0) / r.feedback.length) * 10) / 10,
  }));
}

/** Completed interviews this interviewer led or sat on that still have no feedback from them: their to-do list. */
export function pendingFeedback(db: Db, user: AuthUser) {
  const me = meOf(db, user);
  if (!me) return [];
  return db.prepare(
    `SELECT i.id AS interviewId, c.full_name AS candidateName, c.candidate_code AS candidateCode, i.round_name AS round, i.scheduled_start AS interviewStart,
            CASE WHEN i.interviewer_id = ? THEN 'LEAD' ELSE 'PANEL' END AS role
     FROM interviews i JOIN candidates c ON c.id = i.candidate_id
     WHERE i.status = 'COMPLETED'
       AND (i.interviewer_id = ? OR EXISTS (SELECT 1 FROM interview_panel_members pm WHERE pm.interview_id = i.id AND pm.interviewer_id = ?))
       AND NOT EXISTS (SELECT 1 FROM interview_feedback f WHERE f.interview_id = i.id AND f.interviewer_id = ?)
     ORDER BY i.scheduled_start DESC, i.id`,
  ).all(me, me, me, me);
}

