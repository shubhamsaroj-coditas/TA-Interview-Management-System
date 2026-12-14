import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { DateTime } from 'luxon';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';
import type { AuthUser } from '../src/security/auth.js';
import * as tracking from '../src/services/trackingService.js';

const PW = 'Demo#Pass123';
// Fixed past day so service calls can pass an explicit clock. 10:00 IST = 04:30Z.
const DATE = '2026-01-15';
const at = (hhmmUtc: string) => new Date(`${DATE}T${hhmmUtc}:00.000Z`);
const iso = (hhmmUtc: string) => at(hhmmUtc).toISOString();

let db: Db;
let app: Express;
let admin: AuthUser, ta: AuthUser, reception: AuthUser;
let cand: number;

const user = (id: number, roles: AuthUser['roles']): AuthUser => ({ id, email: 'x', fullName: 'X', roles });

function addInterview(candidateId: number, round: string, startUtc: string, extra: { interviewerId?: number | null; status?: string } = {}): number {
  return Number(
    db
      .prepare('INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, status) VALUES (?,?,?,?,?,?,?)')
      .run(candidateId, round, extra.interviewerId ?? null, iso(startUtc), 60, iso(startUtc), extra.status ?? 'SCHEDULED').lastInsertRowid,
  );
}
function addCandidate(n: number, name: string): number {
  return Number(
    db
      .prepare(`INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position, source) VALUES (?,?,?,?,?,?,?)`)
      .run(`CAN-2026-${String(n).padStart(5, '0')}`, name, `${n}@example.com`, `98000${10000 + n}`, `98000${10000 + n}`, 'Engineer', 'Referral').lastInsertRowid,
  );
}
const visitOf = (candidateId: number, date = DATE) => (db.prepare('SELECT id FROM candidate_attendance WHERE candidate_id = ? AND visit_date = ?').get(candidateId, date) as { id: number }).id;
const rowOf = (u: AuthUser, visitId: number, now: Date) => tracking.listTracking(db, u, { date: DATE, page: 1, size: 50 }, now).rows.find((r) => r.visitId === visitId)!;

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
  const id = (email: string) => (db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number }).id;
  admin = user(id('admin@ta-ims.local'), ['ADMIN']);
  ta = user(id('ta@ta-ims.local'), ['TA']);
  reception = user(id('reception@ta-ims.local'), ['RECEPTION']);
  cand = addCandidate(900, 'Track Tester');
});

describe('TRK-01..06: lifecycle with server-side timestamps', () => {
  it('runs check-in, start, end and check-out and records server times', () => {
    const iv = addInterview(cand, 'Technical Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    expect(rowOf(reception, visit, at('04:00')).status).toBe('EXPECTED');

    tracking.checkIn(db, reception, visit, at('04:25'));
    let row = rowOf(reception, visit, at('04:26'));
    expect(row).toMatchObject({ status: 'ARRIVED', entryTime: iso('04:25'), addedBy: 'Priya Sharma' });

    tracking.startInterview(db, ta, visit, iv, at('04:50'));
    expect(rowOf(ta, visit, at('04:51'))).toMatchObject({ status: 'IN_PROGRESS', interviewStart: iso('04:50') });

    tracking.endInterview(db, ta, visit, iv, at('05:35'));
    expect(rowOf(ta, visit, at('05:36'))).toMatchObject({ status: 'COMPLETED', interviewEnd: iso('05:35') });

    tracking.checkOut(db, reception, visit, at('05:40'));
    row = rowOf(ta, visit, at('05:41'));
    expect(row).toMatchObject({ status: 'CHECKED_OUT', exitTime: iso('05:40') });
    // TRK-07..09: 04:25 -> 04:50 = 25, 04:50 -> 05:35 = 45, 04:25 -> 05:40 = 75
    expect(row).toMatchObject({ waitingMinutes: 25, interviewMinutes: 45, officeMinutes: 75 });
  });

  it('TRK-16: two rounds share one entry and one exit', () => {
    const r1 = addInterview(cand, 'Round 1', '04:30');
    const r2 = addInterview(cand, 'Round 2', '06:00');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    tracking.checkIn(db, reception, visit, at('04:30'));
    tracking.startInterview(db, ta, visit, r1, at('04:35'));
    tracking.endInterview(db, ta, visit, r1, at('05:20'));
    tracking.startInterview(db, ta, visit, r2, at('06:05')); // a new round can start after the first completed
    tracking.endInterview(db, ta, visit, r2, at('06:35'));
    tracking.checkOut(db, reception, visit, at('06:40'));
    const row = rowOf(ta, visit, at('07:00'));
    expect(row).toMatchObject({ entryTime: iso('04:30'), exitTime: iso('06:40'), interviewStart: iso('04:35'), interviewEnd: iso('06:35'), waitingMinutes: 5, interviewMinutes: 75, officeMinutes: 130 });
    expect(row.interviews.map((i) => i.status)).toEqual(['COMPLETED', 'COMPLETED']);
  });
});

describe('TRK-02/13/14/15: event order and duplicates', () => {
  it('rejects out-of-order and duplicate events', () => {
    const iv = addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    expect(() => tracking.startInterview(db, ta, visit, iv, at('04:31'))).toThrow(/checked in/);
    expect(() => tracking.checkOut(db, ta, visit, at('04:31'))).toThrow(/not checked in/);
    tracking.checkIn(db, ta, visit, at('04:20'));
    expect(() => tracking.checkIn(db, ta, visit, at('04:21'))).toThrow(/already checked in/);
    expect(rowOf(ta, visit, at('04:22')).entryTime).toBe(iso('04:20')); // unchanged
    tracking.startInterview(db, ta, visit, iv, at('04:35'));
    expect(() => tracking.checkOut(db, ta, visit, at('04:40'))).toThrow(/in progress/);
    expect(() => tracking.startInterview(db, ta, visit, iv, at('04:41'))).toThrow();
    expect(() => tracking.endInterview(db, ta, visit, 99999, at('04:42'))).toThrow(/not found/i);
  });
});

describe('TRK-03/10/11/12: waiting status and highlight', () => {
  it('becomes Waiting after the scheduled time, and is highlighted only above the threshold', () => {
    addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    tracking.checkIn(db, reception, visit, at('04:10'));
    expect(rowOf(ta, visit, at('04:20')).status).toBe('ARRIVED'); // scheduled time not reached
    const waiting = rowOf(ta, visit, at('04:31'));
    expect(waiting.status).toBe('WAITING');
    expect(waiting.waitingMinutes).toBe(21);
    expect(waiting.waitingExceeded).toBe(true);

    // exactly 15 minutes is not highlighted (TRK-11)
    expect(rowOf(ta, visit, at('04:25')).waitingMinutes).toBe(15);
    expect(rowOf(ta, visit, at('04:25')).waitingExceeded).toBe(false);

    // threshold follows the setting (TRK-12)
    db.prepare(`UPDATE app_settings SET value = '10' WHERE setting_key = 'waiting_threshold_minutes'`).run();
    expect(rowOf(ta, visit, at('04:25')).waitingExceeded).toBe(true);
  });

  it('stops counting once the interview starts', () => {
    const iv = addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    tracking.checkIn(db, reception, visit, at('04:10'));
    tracking.startInterview(db, ta, visit, iv, at('04:40'));
    const row = rowOf(ta, visit, at('09:00'));
    expect(row.waitingMinutes).toBe(30);
    expect(row.waitingExceeded).toBe(false);
  });
});

describe('TRK-22/23/24: No Show and cancelled', () => {
  it('marks No Show by hand, including the scheduled interviews', () => {
    const iv = addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    tracking.markNoShow(db, reception, visit, at('04:05'));
    expect(rowOf(ta, visit, at('04:10')).status).toBe('NO_SHOW');
    expect((db.prepare('SELECT status FROM interviews WHERE id = ?').get(iv) as any).status).toBe('NO_SHOW');
    expect(() => tracking.markNoShow(db, reception, visit, at('04:06'))).toThrow(/not arrived/);
  });

  it('marks No Show automatically after the grace period, not before', () => {
    const iv = addInterview(cand, 'Round 1', '04:30');
    expect(rowOf(ta, (tracking.refreshVisits(db, DATE, at('04:00')), visitOf(cand)), at('04:59')).status).toBe('EXPECTED'); // 29 min late
    const row = rowOf(ta, visitOf(cand), at('05:01')); // 31 min late; grace is 30
    expect(row.status).toBe('NO_SHOW');
    expect((db.prepare('SELECT status FROM interviews WHERE id = ?').get(iv) as any).status).toBe('NO_SHOW');
    const log = db.prepare(`SELECT performed_by AS by, action FROM audit_logs WHERE action = 'AUTO_NO_SHOW'`).get() as any;
    expect(log).toMatchObject({ by: null });
  });

  it('shows No Show when the interview was already marked No Show elsewhere', () => {
    addInterview(cand, 'Round 1', '04:30', { status: 'NO_SHOW' });
    tracking.refreshVisits(db, DATE, at('04:00'));
    expect(rowOf(ta, visitOf(cand), at('04:00')).status).toBe('NO_SHOW');
  });

  it('shows no interview duration until an interview has ended', () => {
    const iv = addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    tracking.checkIn(db, reception, visit, at('04:25'));
    tracking.startInterview(db, ta, visit, iv, at('04:30'));
    expect(rowOf(ta, visit, at('04:40')).interviewMinutes).toBeNull();
  });

  it('a late arrival restores a No Show', () => {
    const iv = addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('05:30'));
    const visit = visitOf(cand);
    expect(rowOf(ta, visit, at('05:30')).status).toBe('NO_SHOW');
    tracking.checkIn(db, reception, visit, at('05:35'));
    expect((db.prepare('SELECT status FROM interviews WHERE id = ?').get(iv) as any).status).toBe('SCHEDULED');
    expect(rowOf(ta, visit, at('05:36')).entryTime).toBe(iso('05:35'));
  });

  it('a late arrival does not bring back a No Show interview whose interviewer was booked meanwhile', () => {
    const other = addCandidate(90, 'Someone Else');
    const lead = Number((db.prepare('SELECT id FROM interviewers ORDER BY id LIMIT 1').get() as { id: number } | undefined)?.id
      ?? db.prepare(`INSERT INTO interviewers (employee_id, full_name, email) VALUES ('E-T1','Test Lead','lead@example.com')`).run().lastInsertRowid);
    const mine = Number(db.prepare('INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, status) VALUES (?,?,?,?,?,?,?)')
      .run(cand, 'Round 1', lead, iso('04:30'), 60, iso('05:30'), 'SCHEDULED').lastInsertRowid);
    tracking.refreshVisits(db, DATE, at('05:45'));
    const visit = visitOf(cand);
    expect((db.prepare('SELECT status FROM interviews WHERE id = ?').get(mine) as any).status).toBe('NO_SHOW');
    // the slot is given to another candidate with the same interviewer
    db.prepare('INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, status) VALUES (?,?,?,?,?,?,?)')
      .run(other, 'Round 1', lead, iso('04:45'), 60, iso('05:45'), 'SCHEDULED');
    tracking.checkIn(db, reception, visit, at('05:46'));
    expect(rowOf(ta, visit, at('05:47')).entryTime).toBe(iso('05:46')); // the arrival is still recorded
    expect((db.prepare('SELECT status FROM interviews WHERE id = ?').get(mine) as any).status).toBe('NO_SHOW'); // but no double booking
  });

  it("refuses to check in, check out or mark No Show a visit that is not today's", () => {
    addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    const nextDay = new Date(`2026-01-16T04:00:00.000Z`);
    expect(() => tracking.checkIn(db, reception, visit, nextDay)).toThrow(/today/i);
    expect(() => tracking.markNoShow(db, reception, visit, nextDay)).toThrow(/today/i);
    tracking.checkIn(db, reception, visit, at('04:10'));
    expect(() => tracking.checkOut(db, reception, visit, nextDay)).toThrow(/today/i);
  });

  it('shows Cancelled when every interview is cancelled', () => {
    const iv = addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    db.prepare(`UPDATE interviews SET status = 'CANCELLED' WHERE id = ?`).run(iv);
    expect(rowOf(ta, visitOf(cand), at('04:01')).status).toBe('CANCELLED');
    expect(() => tracking.checkIn(db, ta, visitOf(cand), at('04:02'))).toThrow(/cannot be checked in/);
  });
});

describe('TRK-17..20: admin corrections', () => {
  function completedVisit() {
    const iv = addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    const visit = visitOf(cand);
    tracking.checkIn(db, reception, visit, at('04:25'));
    tracking.startInterview(db, ta, visit, iv, at('04:50'));
    tracking.endInterview(db, ta, visit, iv, at('05:35'));
    tracking.checkOut(db, reception, visit, at('05:40'));
    return { iv, visit };
  }

  it('corrects a time, recalculates durations and writes audit history', () => {
    const { visit } = completedVisit();
    tracking.correctTime(db, admin, visit, { field: 'entryTime', value: iso('04:40'), reason: 'Reception entered it late' });
    expect(rowOf(admin, visit, at('06:00'))).toMatchObject({ entryTime: iso('04:40'), waitingMinutes: 10, officeMinutes: 60 });
    const history = tracking.visitHistory(db, visit);
    expect(history[0]).toMatchObject({ action: 'CORRECT_TIME', field: 'entryTime', oldValue: iso('04:25'), newValue: iso('04:40'), reason: 'Reception entered it late', performedBy: 'System Administrator' });
    expect(history.some((h) => h.action === 'CHECK_IN')).toBe(true);
  });

  it('corrects an interview time and keeps the order valid', () => {
    const { iv, visit } = completedVisit();
    tracking.correctTime(db, admin, visit, { field: 'interviewEnd', value: iso('05:30'), reason: 'Ended earlier', interviewId: iv });
    expect(rowOf(admin, visit, at('06:00')).interviewMinutes).toBe(40);
    const fail = (input: Parameters<typeof tracking.correctTime>[3]) => expect(() => tracking.correctTime(db, admin, visit, input));
    fail({ field: 'entryTime', value: iso('04:55'), reason: 'Too late' }).toThrow(/before the candidate entered/); // after start 04:50
    fail({ field: 'exitTime', value: iso('04:10'), reason: 'Too early' }).toThrow();
    fail({ field: 'interviewEnd', value: iso('04:40'), reason: 'Before start', interviewId: iv }).toThrow(/after its start/);
    fail({ field: 'exitTime', value: iso('05:20'), reason: 'Before end' }).toThrow(/after the candidate left/);
    fail({ field: 'interviewStart', value: iso('05:00'), reason: 'No interview id' }).toThrow(/interviewId/);
    fail({ field: 'entryTime', value: new Date(Date.now() + 3_600_000).toISOString(), reason: 'Future time' }).toThrow();
    // nothing changed by the rejected attempts
    expect(rowOf(admin, visit, at('06:00'))).toMatchObject({ entryTime: iso('04:25'), exitTime: iso('05:40') });
  });

  it('refuses to correct a time that was never recorded', () => {
    addInterview(cand, 'Round 1', '04:30');
    tracking.refreshVisits(db, DATE, at('04:00'));
    expect(() => tracking.correctTime(db, admin, visitOf(cand), { field: 'exitTime', value: iso('05:00'), reason: 'Nothing there' })).toThrow(/not been recorded/);
  });
});

// ---------------------------------------------------------------------------------------------
// HTTP: access control, validation, filters, interviewer scoping (real clock, relative times)
// ---------------------------------------------------------------------------------------------
async function token(email: string, password = PW): Promise<{ Authorization: string }> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { Authorization: `Bearer ${res.body.accessToken}` };
}
const asAdmin = () => token('admin@ta-ims.local', 'Admin#Test1');

/** An interview about an hour from now, with a visit, so the real clock does not change its state. */
function liveVisit(interviewerEmail = 'interviewer@ta-ims.local') {
  const c = addCandidate(901, 'Live Tester');
  const start = new Date(Date.now() + 3_600_000).toISOString();
  const ivr = db.prepare(`SELECT i.id FROM interviewers i JOIN users u ON u.id = i.user_id WHERE u.email = ?`).get(interviewerEmail) as { id: number };
  const iv = Number(
    db.prepare(`INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, status) VALUES (?,?,?,?,?,?, 'SCHEDULED')`).run(c, 'Live Round', ivr.id, start, 30, start).lastInsertRowid,
  );
  const date = DateTime.fromISO(start).setZone('Asia/Kolkata').toFormat('yyyy-LL-dd');
  return { c, iv, date };
}

describe('access control (HTTP)', () => {
  it('requires sign-in and validates input', async () => {
    expect((await request(app).get('/api/tracking')).status).toBe(401);
    expect((await request(app).get('/api/tracking?date=bad').set(await asAdmin())).status).toBe(400);
    expect((await request(app).get('/api/tracking?status=BOGUS').set(await asAdmin())).status).toBe(400);
  });

  it('check-in via the API ignores any time sent by the client (TRK-02)', async () => {
    const { date } = liveVisit();
    const rec = await token('reception@ta-ims.local');
    const list = await request(app).get(`/api/tracking?date=${date}&q=Live`).set(rec);
    const visitId = list.body.content[0].visitId;
    const before = Date.now();
    const res = await request(app).post(`/api/tracking/${visitId}/check-in`).set(rec).send({ entryTime: '2020-01-01T00:00:00.000Z' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ARRIVED');
    expect(Date.parse(res.body.entryTime)).toBeGreaterThanOrEqual(before - 1000);
    expect((await request(app).post(`/api/tracking/${visitId}/check-in`).set(rec)).status).toBe(409);
  });

  it('TRK-21: only Admin can correct times; TA can read history, Reception cannot', async () => {
    const { date } = liveVisit();
    const ta = await token('ta@ta-ims.local');
    const rec = await token('reception@ta-ims.local');
    const ivw = await token('interviewer@ta-ims.local');
    const visitId = (await request(app).get(`/api/tracking?date=${date}&q=Live`).set(ta)).body.content[0].visitId;
    await request(app).post(`/api/tracking/${visitId}/check-in`).set(rec);
    const body = { field: 'entryTime', value: new Date(Date.now() - 60_000).toISOString(), reason: 'Fixing the time' };
    for (const who of [ta, rec, ivw]) expect((await request(app).patch(`/api/tracking/${visitId}/times`).set(who).send(body)).status).toBe(403);
    expect((await request(app).patch(`/api/tracking/${visitId}/times`).set(await asAdmin()).send(body)).status).toBe(200);
    // reason is required (TRK-18)
    const noReason = await request(app).patch(`/api/tracking/${visitId}/times`).set(await asAdmin()).send({ ...body, reason: '' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.details[0].field).toBe('reason');
    expect((await request(app).get(`/api/tracking/${visitId}/history`).set(ta)).status).toBe(200);
    expect((await request(app).get(`/api/tracking/${visitId}/history`).set(rec)).status).toBe(403);
  });

  it('Reception cannot start interviews; an unassigned interviewer cannot either (TRK-27)', async () => {
    const { date, iv } = liveVisit('interviewer@ta-ims.local');
    const ta = await token('ta@ta-ims.local');
    const rec = await token('reception@ta-ims.local');
    const visitId = (await request(app).get(`/api/tracking?date=${date}&q=Live`).set(ta)).body.content[0].visitId;
    await request(app).post(`/api/tracking/${visitId}/check-in`).set(rec);
    expect((await request(app).post(`/api/tracking/${visitId}/start`).set(rec).send({ interviewId: iv })).status).toBe(403);

    // a second interviewer account, linked to a different interviewer
    const other = db.prepare(`SELECT id FROM interviewers WHERE name = 'Vikram Singh'`).get() as { id: number };
    const hash = (db.prepare(`SELECT password_hash h FROM users WHERE email = 'ta@ta-ims.local'`).get() as any).h;
    const uid = Number(db.prepare(`INSERT INTO users (full_name, email, password_hash) VALUES ('Vikram', 'vikram@test.local', ?)`).run(hash).lastInsertRowid);
    db.prepare(`INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'INTERVIEWER'`).run(uid);
    db.prepare('UPDATE interviewers SET user_id = ? WHERE id = ?').run(uid, other.id);
    const stranger = await token('vikram@test.local');
    expect((await request(app).post(`/api/tracking/${visitId}/start`).set(stranger).send({ interviewId: iv })).status).toBe(403);

    // the assigned interviewer may
    const mine = await token('interviewer@ta-ims.local');
    const started = await request(app).post(`/api/tracking/${visitId}/start`).set(mine).send({ interviewId: iv });
    expect(started.status).toBe(200);
    expect(started.body.status).toBe('IN_PROGRESS');
    expect((await request(app).post(`/api/tracking/${visitId}/end`).set(mine).send({ interviewId: iv })).body.status).toBe('COMPLETED');
  });
});

describe('TRK-25/26: list, filters and scoping (HTTP)', () => {
  it('builds visits from interviews and filters by candidate, position and status', async () => {
    const ta = await token('ta@ta-ims.local');
    const { date } = liveVisit();
    const all = await request(app).get(`/api/tracking?date=${date}&size=50`).set(ta);
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ date, waitingThresholdMinutes: 15, timezone: 'Asia/Kolkata' });
    const names = all.body.content.map((r: any) => r.candidateName);
    expect(names).toContain('Live Tester');
    const byName = await request(app).get(`/api/tracking?date=${date}&q=live`).set(ta);
    expect(byName.body.content.map((r: any) => r.candidateName)).toEqual(['Live Tester']);
    expect((await request(app).get(`/api/tracking?date=${date}&position=Engineer&status=EXPECTED`).set(ta)).body.content.some((r: any) => r.candidateName === 'Live Tester')).toBe(true);
    expect((await request(app).get(`/api/tracking?date=${date}&status=CHECKED_OUT`).set(ta)).body.content.some((r: any) => r.candidateName === 'Live Tester')).toBe(false);
    expect((await request(app).get(`/api/tracking?date=${date}&q=zzzz`).set(ta)).body.totalElements).toBe(0);
  });

  it('shows interviewers only their own candidates and hides contact numbers', async () => {
    const { date } = liveVisit('interviewer@ta-ims.local');
    const other = addCandidate(902, 'Not Mine');
    const vik = db.prepare(`SELECT id FROM interviewers WHERE name = 'Vikram Singh'`).get() as { id: number };
    const start = new Date(Date.now() + 3_600_000).toISOString();
    db.prepare(`INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, status) VALUES (?,?,?,?, 'SCHEDULED')`).run(other, 'Other', vik.id, start);
    const res = await request(app).get(`/api/tracking?date=${date}&size=50`).set(await token('interviewer@ta-ims.local'));
    const names = res.body.content.map((r: any) => r.candidateName);
    expect(names).toContain('Live Tester');
    expect(names).not.toContain('Not Mine');
    expect(res.body.content.every((r: any) => r.contactNumber === null)).toBe(true);
    expect(res.body.content.find((r: any) => r.candidateName === 'Live Tester').interviews[0].canProgress).toBe(true);
  });

  it('Admin sees the Added By user and the demo visits for today', async () => {
    const res = await request(app).get('/api/tracking?size=50').set(await asAdmin());
    expect(res.body.totalElements).toBeGreaterThanOrEqual(7);
    expect(res.body.content.some((r: any) => r.addedBy === 'Neha Kapoor')).toBe(true);
  });
});
