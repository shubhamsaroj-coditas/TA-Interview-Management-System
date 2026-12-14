import type { Db } from '../db/database.js';
import { notFound } from '../errors/AppError.js';
import type { AuthUser } from '../security/auth.js';
import { buildPage } from '../utils/pagination.js';
import { formatInZone, getSetting, getTimezone, localDayRange, minutesBetween } from '../utils/time.js';
import { activeChannels, type NotificationPayload } from './notificationChannels.js';

type Draft = Omit<NotificationPayload, 'recipientUserId'>;

/**
 * Sends one notification to each person, through every channel. Inactive accounts and the person who caused the event
 * are skipped, and nobody gets the same notification twice. A failing channel never breaks the action that raised the event.
 */
export function notifyUsers(db: Db, userIds: Iterable<number>, draft: Draft, actorId?: number | null): void {
  const ids = [...new Set(userIds)].filter((id) => id !== actorId);
  if (!ids.length) return;
  const active = db.prepare(`SELECT id FROM users WHERE active = 1 AND id IN (${ids.map(() => '?').join(',')})`).all(...ids) as Array<{ id: number }>;
  for (const { id } of active) {
    for (const channel of activeChannels()) {
      try {
        channel.deliver(db, { ...draft, recipientUserId: id });
      } catch (e) {
        console.error(`Notification channel "${channel.name}" failed:`, (e as Error).message);
      }
    }
  }
}

const taUsers = (db: Db): number[] =>
  (db.prepare(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE r.name = 'TA'`).all() as Array<{ id: number }>).map((r) => r.id);

/** Login accounts of interviewers (by interviewer id). Interviewers without a login cannot be notified in-app. */
const loginsOf = (db: Db, interviewerIds: Array<number | null>): number[] => {
  const ids = interviewerIds.filter((i): i is number => i !== null);
  if (!ids.length) return [];
  return (db.prepare(`SELECT user_id AS id FROM interviewers WHERE user_id IS NOT NULL AND id IN (${ids.map(() => '?').join(',')})`).all(...ids) as Array<{ id: number }>).map((r) => r.id);
};

interface Ctx { candidate: string; round: string; start: string | null; lead: number | null; panel: number[]; when: string }
const context = (db: Db, interviewId: number): Ctx => {
  const r = db.prepare(`SELECT i.round_name AS round, i.scheduled_start AS start, i.interviewer_id AS lead, c.full_name AS candidate FROM interviews i JOIN candidates c ON c.id = i.candidate_id WHERE i.id = ?`).get(interviewId) as { round: string; start: string | null; lead: number | null; candidate: string };
  const panel = (db.prepare('SELECT interviewer_id AS id FROM interview_panel_members WHERE interview_id = ?').all(interviewId) as Array<{ id: number }>).map((p) => p.id);
  return { ...r, panel, when: formatInZone(r.start, getTimezone(db), 'dd LLL yyyy, HH:mm') ?? 'a time to be confirmed' };
};
const link = '/interview-schedule';

/** TA are told an interview was scheduled; the interviewer and panel are told they were assigned. */
export function interviewScheduled(db: Db, interviewId: number, actorId: number): void {
  const c = context(db, interviewId);
  notifyUsers(db, taUsers(db), { type: 'INTERVIEW_SCHEDULED', title: 'Interview scheduled', message: `${c.round} for ${c.candidate} on ${c.when}.`, link }, actorId);
  notifyUsers(db, loginsOf(db, [c.lead, ...c.panel]), { type: 'INTERVIEW_ASSIGNED', title: 'You were assigned an interview', message: `${c.round} with ${c.candidate} on ${c.when}.`, link }, actorId);
}

/** Everyone involved before or after the change is told; people newly added are told they were assigned, people removed that they were removed. */
export function interviewRescheduled(db: Db, interviewId: number, actorId: number, before: { lead: number | null; panel: number[] }, reason: string): void {
  const c = context(db, interviewId);
  const now = new Set([c.lead, ...c.panel].filter((i): i is number => i !== null));
  const old = new Set([before.lead, ...before.panel].filter((i): i is number => i !== null));
  const added = [...now].filter((i) => !old.has(i));
  const removed = [...old].filter((i) => !now.has(i));
  const stayed = [...now].filter((i) => old.has(i));
  notifyUsers(db, taUsers(db), { type: 'INTERVIEW_RESCHEDULED', title: 'Interview rescheduled', message: `${c.round} for ${c.candidate} is now ${c.when}. Reason: ${reason}`, link }, actorId);
  notifyUsers(db, loginsOf(db, stayed), { type: 'INTERVIEW_RESCHEDULED', title: 'Interview rescheduled', message: `${c.round} with ${c.candidate} is now ${c.when}. Reason: ${reason}`, link }, actorId);
  notifyUsers(db, loginsOf(db, added), { type: 'INTERVIEW_ASSIGNED', title: 'You were assigned an interview', message: `${c.round} with ${c.candidate} on ${c.when}.`, link }, actorId);
  notifyUsers(db, loginsOf(db, removed), { type: 'INTERVIEW_UNASSIGNED', title: 'You were removed from an interview', message: `${c.round} with ${c.candidate} (now ${c.when}) no longer needs you.`, link }, actorId);
}

export function interviewCancelled(db: Db, interviewId: number, actorId: number, reason: string): void {
  const c = context(db, interviewId);
  const message = `${c.round} for ${c.candidate} on ${c.when} was cancelled. Reason: ${reason}`;
  notifyUsers(db, [...taUsers(db), ...loginsOf(db, [c.lead, ...c.panel])], { type: 'INTERVIEW_CANCELLED', title: 'Interview cancelled', message, link }, actorId);
}

export function candidateArrived(db: Db, candidateId: number, actorId: number | null): void {
  const c = db.prepare('SELECT full_name AS name FROM candidates WHERE id = ?').get(candidateId) as { name: string } | undefined;
  if (!c) return;
  notifyUsers(db, taUsers(db), { type: 'CANDIDATE_ARRIVED', title: 'Candidate arrived', message: `${c.name} has arrived.`, link: '/entry-exit' }, actorId);
}

/**
 * Raises a "waiting too long" alert, once per visit, for TA when a checked-in candidate has waited longer than the
 * threshold in Settings with no interview started. Run on a timer; safe to run any number of times.
 */
export function raiseLongWaitAlerts(db: Db, now: Date = new Date()): number {
  const threshold = Number(getSetting(db, 'waiting_threshold_minutes')) || 15;
  const date = localDayRange(getTimezone(db), now).date;
  const waiting = db.prepare(
    `SELECT a.id, a.candidate_id AS candidateId, a.entry_time AS entry, c.full_name AS name FROM candidate_attendance a JOIN candidates c ON c.id = a.candidate_id
     WHERE a.visit_date = ? AND a.entry_time IS NOT NULL AND a.exit_time IS NULL AND a.visit_status IN ('ARRIVED','WAITING')`,
  ).all(date) as Array<{ id: number; candidateId: number; entry: string; name: string }>;
  let raised = 0;
  for (const v of waiting) {
    const minutes = minutesBetween(v.entry, now.toISOString()) ?? 0;
    if (minutes <= threshold) continue;
    notifyUsers(db, taUsers(db), { type: 'LONG_WAIT', title: 'Candidate waiting too long', message: `${v.name} has been waiting ${minutes} minutes (limit ${threshold}).`, link: '/entry-exit', dedupeKey: `long-wait:${v.id}` });
    raised++;
  }
  return raised;
}

// ------------------------------------------------------------------------------------------ reading (own only)

export interface NotificationItem { id: number; type: string; title: string; message: string; link: string | null; read: boolean; createdAt: string; readAt: string | null }
const map = (r: any): NotificationItem => ({ id: r.id, type: r.type, title: r.title, message: r.message, link: r.link, read: r.read_at !== null, createdAt: r.created_at, readAt: r.read_at });

export const unreadCount = (db: Db, user: AuthUser): number =>
  (db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE recipient_user_id = ? AND read_at IS NULL').get(user.id) as { n: number }).n;

export function listNotifications(db: Db, user: AuthUser, f: { unreadOnly: boolean; page: number; size: number }) {
  const where = `recipient_user_id = ?${f.unreadOnly ? ' AND read_at IS NULL' : ''}`;
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE ${where}`).get(user.id) as { n: number }).n;
  const rows = db.prepare(`SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(user.id, f.size, (f.page - 1) * f.size);
  return { ...buildPage(rows.map(map), total, f.page, f.size), unreadCount: unreadCount(db, user) };
}

/** Another person's notification is reported as not found, so its existence is not revealed. */
export function markRead(db: Db, user: AuthUser, id: number, now: Date = new Date()): NotificationItem {
  const row = db.prepare('SELECT * FROM notifications WHERE id = ? AND recipient_user_id = ?').get(id, user.id);
  if (!row) throw notFound('Notification not found');
  db.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ?').run(now.toISOString(), id);
  return map(db.prepare('SELECT * FROM notifications WHERE id = ?').get(id));
}

export function markAllRead(db: Db, user: AuthUser, now: Date = new Date()): number {
  return Number(db.prepare('UPDATE notifications SET read_at = ? WHERE recipient_user_id = ? AND read_at IS NULL').run(now.toISOString(), user.id).changes);
}
