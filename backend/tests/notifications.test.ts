import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';
import { registerChannel, unregisterChannel, type NotificationChannel, type NotificationPayload } from '../src/services/notificationChannels.js';
import { raiseLongWaitAlerts } from '../src/services/notificationService.js';
import { checkIn } from '../src/services/trackingService.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;
let n = 0;
type Auth = { Authorization: string };
type Person = { id: number; userId: number; auth: Auth };

const token = async (email: string, password = PW): Promise<Auth> => ({ Authorization: `Bearer ${(await request(app).post('/api/auth/login').send({ email, password })).body.accessToken}` });
const asAdmin = () => token('admin@ta-ims.local', 'Admin#Test1');
const asTa = () => token('ta@ta-ims.local');
const asReception = () => token('reception@ta-ims.local');
const userId = (email: string) => (db.prepare('SELECT id FROM users WHERE email = ?').get(email) as any).id as number;
const hash = () => (db.prepare(`SELECT password_hash h FROM users WHERE email = 'ta@ta-ims.local'`).get() as any).h as string;

async function newUser(role: string, name: string): Promise<{ userId: number; email: string }> {
  const email = `${role.toLowerCase()}${++n}@ta-ims.local`;
  const uid = Number(db.prepare('INSERT INTO users (full_name, email, password_hash) VALUES (?,?,?)').run(name, email, hash()).lastInsertRowid);
  db.prepare('INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?').run(uid, role);
  return { userId: uid, email };
}
async function newInterviewer(name: string): Promise<Person> {
  const u = await newUser('INTERVIEWER', name);
  const id = Number(db.prepare('INSERT INTO interviewers (employee_id, user_id, name, email) VALUES (?,?,?,?)').run(`N${n}`, u.userId, name, `iv-${u.email}`).lastInsertRowid);
  return { id, userId: u.userId, auth: await token(u.email) };
}
const candidate = (name = `Cand ${++n}`) => Number(db.prepare(`INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position) VALUES (?,?,?,?,?, 'Dev')`).run(`CAN-N-${++n}`, name, `c${n}@t.local`, `91000000${n}`, `91000000${n}`).lastInsertRowid);
const slot = (hour: number, days = 30) => { const d = new Date(Date.now() + days * 86_400_000); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
const body = (c: number, lead: number, extra: Record<string, unknown> = {}) => ({ candidateId: c, round: 'Technical', interviewerId: lead, panelIds: [], start: slot(10), durationMin: 60, mode: 'OFFLINE', room: 'Room 1', ...extra });
const mine = async (who: Auth, query = '') => (await request(app).get(`/api/notifications${query}`).set(who)).body;
const of = (list: any, type: string) => list.content.filter((x: any) => x.type === type);

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});

describe('NTF-01..06: events reach the right people', () => {
  it('NTF-01/02/03: scheduling tells TA, and assigns the interviewer and each panel member', async () => {
    const lead = await newInterviewer('Lead A');
    const p1 = await newInterviewer('Panel A1');
    const p2 = await newInterviewer('Panel A2');
    const bystander = await newInterviewer('Bystander');
    const res = await request(app).post('/api/interviews').set(await asAdmin()).send(body(candidate('Tara Test'), lead.id, { panelIds: [p1.id, p2.id] }));
    expect(res.status).toBe(201);

    const ta = of(await mine(await asTa()), 'INTERVIEW_SCHEDULED');
    expect(ta).toHaveLength(1);
    expect(ta[0]).toMatchObject({ title: 'Interview scheduled', read: false, link: '/interview-schedule' });
    expect(ta[0].message).toContain('Tara Test');
    for (const p of [lead, p1, p2]) {
      const list = await mine(p.auth);
      expect(of(list, 'INTERVIEW_ASSIGNED')).toHaveLength(1);
      expect(list.content[0].message).toContain('Tara Test');
    }
    expect((await mine(bystander.auth)).content).toHaveLength(0);
    expect((await mine(await asReception())).content).toHaveLength(0);
  });

  it('the person who scheduled is not notified about their own action', async () => {
    const lead = await newInterviewer('Lead B');
    const other = await newUser('TA', 'Second TA');
    await request(app).post('/api/interviews').set(await asTa()).send(body(candidate(), lead.id));
    expect(of(await mine(await asTa()), 'INTERVIEW_SCHEDULED')).toHaveLength(0);
    expect(of(await mine(await token(other.email)), 'INTERVIEW_SCHEDULED')).toHaveLength(1);
  });

  it('NTF-04: a reschedule tells TA, staying people (new time and reason), newly added people and removed people', async () => {
    const lead = await newInterviewer('Lead C');
    const stays = await newInterviewer('Stays');
    const leaves = await newInterviewer('Leaves');
    const joins = await newInterviewer('Joins');
    const admin = await asAdmin();
    const created = (await request(app).post('/api/interviews').set(admin).send(body(candidate('Resch Cand'), lead.id, { panelIds: [stays.id, leaves.id] }))).body;
    const res = await request(app).post(`/api/interviews/${created.id}/reschedule`).set(admin).send({ interviewerId: lead.id, panelIds: [stays.id, joins.id], start: slot(14), durationMin: 60, mode: 'OFFLINE', room: 'Room 2', reason: 'Candidate asked for the afternoon' });
    expect(res.status).toBe(200);

    expect(of(await mine(await asTa()), 'INTERVIEW_RESCHEDULED')[0].message).toMatch(/Resch Cand.*Candidate asked for the afternoon/);
    for (const p of [lead, stays]) expect(of(await mine(p.auth), 'INTERVIEW_RESCHEDULED')[0].message).toContain('Candidate asked for the afternoon');
    expect(of(await mine(joins.auth), 'INTERVIEW_ASSIGNED')).toHaveLength(1);
    expect(of(await mine(joins.auth), 'INTERVIEW_RESCHEDULED')).toHaveLength(0);
    expect(of(await mine(leaves.auth), 'INTERVIEW_UNASSIGNED')).toHaveLength(1);
    expect(of(await mine(leaves.auth), 'INTERVIEW_RESCHEDULED')).toHaveLength(0);
  });

  it('NTF-05: cancelling tells TA, the interviewer and panel, with the reason', async () => {
    const lead = await newInterviewer('Lead D');
    const panel = await newInterviewer('Panel D');
    const admin = await asAdmin();
    const created = (await request(app).post('/api/interviews').set(admin).send(body(candidate('Cancel Cand'), lead.id, { panelIds: [panel.id] }))).body;
    expect((await request(app).post(`/api/interviews/${created.id}/cancel`).set(admin).send({ reason: 'Position closed' })).status).toBe(200);
    for (const who of [await asTa(), lead.auth, panel.auth]) {
      const c = of(await mine(who), 'INTERVIEW_CANCELLED');
      expect(c).toHaveLength(1);
      expect(c[0].message).toMatch(/Cancel Cand.*Position closed/);
    }
  });

  it('a failed action creates no notification', async () => {
    const lead = await newInterviewer('Lead E');
    const bad = await request(app).post('/api/interviews').set(await asAdmin()).send(body(candidate(), lead.id, { room: null }));
    expect(bad.status).toBe(400);
    expect((await mine(lead.auth)).content).toHaveLength(0);
  });

  it('NTF-06: a check-in tells TA with a link to entry and exit', () => {
    const c = candidate('Arriving Cand');
    const lead = db.prepare('SELECT id FROM interviewers LIMIT 1').get() as any;
    const start = new Date(Date.now() + 3_600_000).toISOString();
    db.prepare(`INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, mode, status) VALUES (?, 'R', ?, ?, 60, ?, 'OFFLINE', 'SCHEDULED')`).run(c, lead.id, start, start);
    const visitDate = start; // visit row for today's local date
    db.prepare(`INSERT INTO candidate_attendance (candidate_id, visit_date) VALUES (?, ?)`).run(c, new Date().toISOString().slice(0, 10));
    const visit = db.prepare('SELECT id FROM candidate_attendance WHERE candidate_id = ?').get(c) as any;
    void visitDate;
    checkIn(db, { id: userId('reception@ta-ims.local'), email: '', fullName: '', roles: ['RECEPTION'] }, visit.id);
    const rows = db.prepare(`SELECT * FROM notifications WHERE type = 'CANDIDATE_ARRIVED' AND recipient_user_id = ?`).all(userId('ta@ta-ims.local')) as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: 'Candidate arrived', link: '/entry-exit' });
    expect(rows[0].message).toContain('Arriving Cand');
  });

  it('NTF-06: a walk-in arrival also tells TA', async () => {
    const admin = await asAdmin();
    const res = await request(app).post('/api/walk-ins').set(admin).send({ fullName: 'Walk Cand', email: 'walk.cand@t.local', mobile: '9876500011', position: 'Dev' });
    expect(res.status).toBe(201);
    expect(of(await mine(await asTa()), 'CANDIDATE_ARRIVED')[0].message).toContain('Walk Cand');
  });
});

describe('NTF-07: long-wait alert', () => {
  beforeEach(() => db.exec('DELETE FROM notifications; DELETE FROM candidate_attendance;')); // demo visits depend on the clock
  const arrive = (minutesAgo: number, name: string, status = 'WAITING') => {
    const c = candidate(name);
    const entry = new Date(Date.now() - minutesAgo * 60_000).toISOString();
    db.prepare(`INSERT INTO candidate_attendance (candidate_id, visit_date, entry_time, visit_status) VALUES (?, ?, ?, ?)`).run(c, new Date().toISOString().slice(0, 10), entry, status);
  };
  const alerts = (uid = userId('ta@ta-ims.local')) => db.prepare(`SELECT * FROM notifications WHERE type = 'LONG_WAIT' AND recipient_user_id = ?`).all(uid) as any[];

  it('alerts once for a candidate waiting more than the threshold, not for one under it, and never repeats', () => {
    arrive(16, 'Long Waiter');
    arrive(10, 'Short Waiter');
    expect(raiseLongWaitAlerts(db)).toBe(1);
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0].message).toMatch(/Long Waiter has been waiting 16 minutes \(limit 15\)/);
    raiseLongWaitAlerts(db);
    raiseLongWaitAlerts(db);
    expect(alerts()).toHaveLength(1);
  });

  it('uses the threshold from Settings, and ignores candidates already in an interview or checked out', () => {
    db.prepare("UPDATE app_settings SET value = '5' WHERE setting_key = 'waiting_threshold_minutes'").run();
    arrive(8, 'Over Five');
    arrive(40, 'In Interview', 'IN_PROGRESS');
    arrive(40, 'Gone Already', 'CHECKED_OUT');
    raiseLongWaitAlerts(db);
    expect(alerts().map((a) => a.message.split(' has')[0])).toEqual(['Over Five']);
  });

  it('a later check-run still alerts a person who crosses the threshold afterwards', () => {
    arrive(10, 'Almost');
    expect(raiseLongWaitAlerts(db)).toBe(0);
    expect(raiseLongWaitAlerts(db, new Date(Date.now() + 10 * 60_000))).toBe(1);
  });

  it('alerts every TA once, and Reception and Admin are not alerted', async () => {
    const other = await newUser('TA', 'TA Two');
    arrive(20, 'Waiter');
    raiseLongWaitAlerts(db);
    expect(alerts(other.userId)).toHaveLength(1);
    expect(alerts(userId('reception@ta-ims.local'))).toHaveLength(0);
    expect(alerts(userId('admin@ta-ims.local'))).toHaveLength(0);
  });
});

describe('NTF-08..13: reading and read state', () => {
  const seed = (uid: number, count: number) => { for (let i = 1; i <= count; i++) db.prepare(`INSERT INTO notifications (recipient_user_id, type, title, message, created_at) VALUES (?, 'X', ?, ?, ?)`).run(uid, `T${i}`, `M${i}`, `2026-01-01T00:00:0${i}.000Z`); };

  it('NTF-08: the unread count and the list agree, newest first, with paging', async () => {
    const ta = await asTa();
    seed(userId('ta@ta-ims.local'), 3);
    expect((await request(app).get('/api/notifications/unread-count').set(ta)).body).toEqual({ count: 3 });
    const list = await mine(ta, '?size=2');
    expect(list).toMatchObject({ unreadCount: 3, totalElements: 3, totalPages: 2, size: 2 });
    expect(list.content.map((x: any) => x.title)).toEqual(['T3', 'T2']);
    expect(list.content[0].createdAt).toMatch(/Z$/);
  });

  it('NTF-09: marking one read lowers the count, keeps the notification and is repeatable', async () => {
    const ta = await asTa();
    seed(userId('ta@ta-ims.local'), 3);
    const first = (await mine(ta)).content[0];
    const res = await request(app).post(`/api/notifications/${first.id}/read`).set(ta);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: first.id, read: true });
    expect(res.body.readAt).toMatch(/Z$/);
    expect((await mine(ta)).unreadCount).toBe(2);
    const again = await request(app).post(`/api/notifications/${first.id}/read`).set(ta);
    expect(again.body.readAt).toBe(res.body.readAt);
    expect((await mine(ta, '?unread=true')).content).toHaveLength(2);
    expect((await mine(ta)).content).toHaveLength(3);
  });

  it('NTF-10: mark all read sets the badge to zero', async () => {
    const ta = await asTa();
    seed(userId('ta@ta-ims.local'), 4);
    expect((await request(app).post('/api/notifications/read-all').set(ta)).body).toEqual({ updated: 4 });
    expect((await request(app).get('/api/notifications/unread-count').set(ta)).body).toEqual({ count: 0 });
  });

  it('NTF-11: a new event appears on the next fetch without any other action', async () => {
    const lead = await newInterviewer('Polled');
    expect((await mine(lead.auth)).unreadCount).toBe(0);
    await request(app).post('/api/interviews').set(await asAdmin()).send(body(candidate(), lead.id));
    expect((await mine(lead.auth)).unreadCount).toBe(1);
  });

  it('NTF-12: a user sees only their own notifications, and nobody can ask for another user’s', async () => {
    seed(userId('ta@ta-ims.local'), 2);
    seed(userId('reception@ta-ims.local'), 1);
    expect((await mine(await asTa())).totalElements).toBe(2);
    expect((await mine(await asReception())).totalElements).toBe(1);
    expect((await mine(await asAdmin())).totalElements).toBe(0);
    const spoof = await mine(await asReception(), `?userId=${userId('ta@ta-ims.local')}&recipientUserId=${userId('ta@ta-ims.local')}`);
    expect(spoof.totalElements).toBe(1);
    expect((await request(app).get('/api/notifications')).status).toBe(401);
  });

  it('NTF-13: marking someone else’s notification read fails and changes nothing; read-all affects only the caller', async () => {
    seed(userId('ta@ta-ims.local'), 2);
    const taRow = (await mine(await asTa())).content[0];
    const res = await request(app).post(`/api/notifications/${taRow.id}/read`).set(await asReception());
    expect(res.status).toBe(404);
    expect((await mine(await asTa())).unreadCount).toBe(2);
    await request(app).post('/api/notifications/read-all').set(await asReception());
    expect((await mine(await asTa())).unreadCount).toBe(2);
    expect((await request(app).post('/api/notifications/99999/read').set(await asTa())).status).toBe(404);
    expect((await request(app).post('/api/notifications/abc/read').set(await asTa())).status).toBe(400);
  });

  it('every role can read their own', async () => {
    for (const who of [await asAdmin(), await asTa(), await asReception(), await token('interviewer@ta-ims.local')]) {
      expect((await request(app).get('/api/notifications').set(who)).status).toBe(200);
    }
  });
});

describe('NTF-14/15: channels and inactive users', () => {
  const recorded: NotificationPayload[] = [];
  const email: NotificationChannel = { name: 'test-email', deliver: (_db, p) => { recorded.push(p); } };
  beforeEach(() => { recorded.length = 0; registerChannel(email); });
  afterEach(() => unregisterChannel(email));

  it('NTF-14: a newly registered channel receives every event with no change to event code, and in-app still works', async () => {
    const lead = await newInterviewer('Channel Lead');
    await request(app).post('/api/interviews').set(await asAdmin()).send(body(candidate(), lead.id));
    expect(recorded.map((p) => p.type).sort()).toEqual(['INTERVIEW_ASSIGNED', 'INTERVIEW_SCHEDULED']);
    expect(recorded.find((p) => p.type === 'INTERVIEW_ASSIGNED')!.recipientUserId).toBe(lead.userId);
    expect((await mine(lead.auth)).unreadCount).toBe(1);
  });

  it('a failing channel does not break the action or the other channels', async () => {
    const broken: NotificationChannel = { name: 'broken', deliver: () => { throw new Error('smtp down'); } };
    registerChannel(broken);
    const lead = await newInterviewer('Resilient');
    const res = await request(app).post('/api/interviews').set(await asAdmin()).send(body(candidate(), lead.id));
    unregisterChannel(broken);
    expect(res.status).toBe(201);
    expect((await mine(lead.auth)).unreadCount).toBe(1);
  });

  it('NTF-15: a deactivated user is not notified', async () => {
    const lead = await newInterviewer('Gone Soon');
    const active = await newInterviewer('Still Here');
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(lead.userId);
    await request(app).post('/api/interviews').set(await asAdmin()).send(body(candidate(), active.id, { panelIds: [lead.id] }));
    expect(db.prepare('SELECT COUNT(*) n FROM notifications WHERE recipient_user_id = ?').get(lead.userId)).toEqual({ n: 0 });
    expect((await mine(active.auth)).unreadCount).toBe(1);
    expect(recorded.every((p) => p.recipientUserId !== lead.userId)).toBe(true);
  });

  it('an interviewer with no login is simply skipped', async () => {
    const orphan = Number(db.prepare(`INSERT INTO interviewers (employee_id, name, email) VALUES ('NOLOGIN', 'No Login', 'nologin@t.local')`).run().lastInsertRowid);
    const res = await request(app).post('/api/interviews').set(await asAdmin()).send(body(candidate(), orphan));
    expect(res.status).toBe(201);
  });
});
