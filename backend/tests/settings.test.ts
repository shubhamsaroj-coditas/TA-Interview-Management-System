import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';
import { raiseLongWaitAlerts } from '../src/services/notificationService.js';
import { refreshVisits } from '../src/services/trackingService.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;
type Auth = { Authorization: string };
const token = async (email: string, password = PW): Promise<Auth> => ({ Authorization: `Bearer ${(await request(app).post('/api/auth/login').send({ email, password })).body.accessToken}` });
const asAdmin = () => token('admin@ta-ims.local', 'Admin#Test1');
const asTa = () => token('ta@ta-ims.local');
const asReception = () => token('reception@ta-ims.local');
const asInterviewer = () => token('interviewer@ta-ims.local');
const put = async (body: unknown, who?: Auth) => request(app).put('/api/settings').set(who ?? (await asAdmin())).send(body as object);
const get = async (who?: Auth) => (await request(app).get('/api/settings').set(who ?? (await asAdmin()))).body as any[];
const value = async (field: string) => (await get()).find((s) => s.field === field).value;
const userId = (email: string) => (db.prepare('SELECT id FROM users WHERE email = ?').get(email) as any).id as number;
let n = 0;
const candidate = (name: string) => Number(db.prepare(`INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position) VALUES (?,?,?,?,?, 'Dev')`).run(`CAN-S-${++n}`, name, `s${n}@t.local`, `92000000${n}`, `92000000${n}`).lastInsertRowid);

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});

describe('SET-01/12: defaults', () => {
  it('SET-01: a fresh start has the documented defaults, with labels, types and limits for the screen', async () => {
    const list = await get();
    expect(list.map((s) => [s.field, s.value, s.default])).toEqual([
      ['timezone', 'Asia/Kolkata', 'Asia/Kolkata'], ['waitingThresholdMinutes', 15, 15], ['receptionCanAddWalkIns', false, false], ['noShowGraceMinutes', 30, 30],
    ]);
    expect(list.find((s) => s.field === 'waitingThresholdMinutes')).toMatchObject({ type: 'integer', min: 1, max: 240, label: expect.any(String), description: expect.any(String) });
    expect(list.find((s) => s.field === 'receptionCanAddWalkIns').type).toBe('boolean');
  });

  it('SET-12: a restart (new in-memory database) restores the defaults', async () => {
    await put({ waitingThresholdMinutes: 5, timezone: 'UTC' });
    ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: false }));
    app = createApp({ db });
    expect((await get()).map((s) => s.value)).toEqual(['Asia/Kolkata', 15, false, 30]);
  });
});

describe('SET-02/03: timezone', () => {
  it('SET-02: changing it changes every displayed time at once while stored UTC is untouched', async () => {
    const c = candidate('Zone Cand');
    const entry = '2026-03-10T04:30:00.000Z';
    db.prepare(`INSERT INTO candidate_attendance (candidate_id, visit_date, entry_time, visit_status) VALUES (?, '2026-03-10', ?, 'ARRIVED')`).run(c, entry);
    const admin = await asAdmin();
    const entryShown = async () => (await request(app).get('/api/reports/attendance?from=2026-03-10&to=2026-03-10').set(admin)).body.page.content.find((r: any) => r.candidate === 'Zone Cand').entry;
    expect(await entryShown()).toBe('10:00'); // Asia/Kolkata
    expect((await put({ timezone: 'America/New_York' })).status).toBe(200);
    expect(await entryShown()).toBe('00:30'); // UTC-4 in March 2026 (daylight saving)
    expect((await request(app).get('/api/reports/attendance?from=2026-03-10&to=2026-03-10').set(admin)).body.timezone).toBe('America/New_York');
    expect(db.prepare('SELECT entry_time e FROM candidate_attendance WHERE candidate_id = ?').get(c)).toEqual({ e: entry });
    expect((await request(app).get('/api/tracking').set(admin)).body.timezone).toBe('America/New_York');
    expect((await request(app).get('/api/settings/public').set(admin)).body.timezone).toBe('America/New_York');
  });

  it('the default zone and other common names can be saved again (the runtime lists some under older aliases)', async () => {
    for (const tz of ['Asia/Kolkata', 'Europe/London', 'America/Argentina/Buenos_Aires', 'Etc/GMT+5', 'UTC']) expect((await put({ timezone: tz })).status).toBe(200);
    expect(await value('timezone')).toBe('UTC');
  });

  it('SET-03: an invalid timezone is rejected and nothing changes', async () => {
    for (const bad of ['Mars/Olympus', 'IST', 'EST', 'asia/kolkata', '', 'Asia/Kolkata; DROP TABLE users', 5]) {
      const res = await put({ timezone: bad });
      expect(res.status).toBe(400);
      expect(res.body.details[0].field).toBe('timezone');
    }
    expect(await value('timezone')).toBe('Asia/Kolkata');
  });
});

describe('SET-04/05: waiting threshold', () => {
  const now = new Date('2026-06-10T08:00:00.000Z');
  const waiter = (minutes: number) => {
    const c = candidate('Waiter');
    db.prepare(`INSERT INTO candidate_attendance (candidate_id, visit_date, entry_time, visit_status) VALUES (?, '2026-06-10', ?, 'WAITING')`).run(c, new Date(now.getTime() - minutes * 60_000).toISOString());
  };
  beforeEach(() => db.exec('DELETE FROM notifications; DELETE FROM candidate_attendance;'));

  it('SET-04/11: the highlight limit and the alerts use the new value straight away', async () => {
    waiter(12);
    expect(raiseLongWaitAlerts(db, now)).toBe(0); // 12 < 15
    expect((await request(app).get('/api/tracking').set(await asTa())).body.waitingThresholdMinutes).toBe(15);
    expect((await put({ waitingThresholdMinutes: 10 })).status).toBe(200);
    expect((await request(app).get('/api/tracking').set(await asTa())).body.waitingThresholdMinutes).toBe(10);
    expect(raiseLongWaitAlerts(db, now)).toBe(1); // 12 > 10
    expect((db.prepare("SELECT message FROM notifications WHERE type = 'LONG_WAIT' AND recipient_user_id = ?").get(userId('ta@ta-ims.local')) as any).message).toContain('limit 10');
  });

  it('SET-05: zero, negative, text, decimals and huge values are rejected; the edges are accepted', async () => {
    for (const bad of [0, -5, 'abc', '15', 1.5, 241, null]) {
      const res = await put({ waitingThresholdMinutes: bad });
      expect(res.status).toBe(400);
      expect(res.body.details[0].field).toBe('waitingThresholdMinutes');
    }
    expect(await value('waitingThresholdMinutes')).toBe(15);
    expect((await put({ waitingThresholdMinutes: 1 })).status).toBe(200);
    expect((await put({ waitingThresholdMinutes: 240 })).status).toBe(200);
  });
});

describe('SET-06: Reception walk-in permission', () => {
  const walkIn = async (n2: number) => request(app).post('/api/walk-ins').set(await asReception()).send({ fullName: `Walk ${n2}`, email: `walk${n2}@t.local`, mobile: `98000000${n2}`, position: 'Dev' });
  it('turning it on lets Reception register walk-ins, turning it off stops them, with no restart', async () => {
    expect((await walkIn(10)).status).toBe(403);
    expect((await put({ receptionCanAddWalkIns: true })).status).toBe(200);
    expect((await walkIn(11)).status).toBe(201);
    expect((await put({ receptionCanAddWalkIns: false })).status).toBe(200);
    expect((await walkIn(12)).status).toBe(403);
  });
  it('only a real boolean is accepted', async () => {
    for (const bad of ['true', 'yes', 1, null]) expect((await put({ receptionCanAddWalkIns: bad })).status).toBe(400);
    expect(await value('receptionCanAddWalkIns')).toBe(false);
  });
});

describe('SET-07/08: no-show grace period', () => {
  const now = new Date('2026-06-10T08:00:00.000Z');
  const visitOf = (c: number) => (db.prepare("SELECT visit_status s FROM candidate_attendance WHERE candidate_id = ?").get(c) as any)?.s as string;
  const late = (minutesLate: number) => {
    const c = candidate('Late Cand');
    const iv = db.prepare('SELECT id FROM interviewers LIMIT 1').get() as any;
    const start = new Date(now.getTime() - minutesLate * 60_000).toISOString();
    db.prepare(`INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, mode, status) VALUES (?, 'R', ?, ?, 60, ?, 'OFFLINE', 'SCHEDULED')`).run(c, iv.id, start, start);
    return c;
  };
  beforeEach(() => db.exec('DELETE FROM interview_feedback; DELETE FROM interviews; DELETE FROM candidate_attendance;'));

  it('SET-07/11: the automatic No Show uses the current grace period', async () => {
    const c = late(20);
    refreshVisits(db, '2026-06-10', now);
    expect(visitOf(c)).toBe('EXPECTED'); // 20 < 30
    expect((await put({ noShowGraceMinutes: 10 })).status).toBe(200);
    refreshVisits(db, '2026-06-10', now);
    expect(visitOf(c)).toBe('NO_SHOW'); // 20 > 10
  });

  it('a grace period of 0 is honoured (not replaced by the default)', async () => {
    const c = late(1);
    await put({ noShowGraceMinutes: 0 });
    refreshVisits(db, '2026-06-10', now);
    expect(visitOf(c)).toBe('NO_SHOW');
  });

  it('SET-08: negative, decimal, text and huge values are rejected', async () => {
    for (const bad of [-1, 2.5, 'x', 481]) {
      const res = await put({ noShowGraceMinutes: bad });
      expect(res.status).toBe(400);
      expect(res.body.details[0].field).toBe('noShowGraceMinutes');
    }
    expect(await value('noShowGraceMinutes')).toBe(30);
  });
});

describe('SET-09/10: access and audit', () => {
  it('SET-09: only Admin can read the full list or change anything; nobody else’s attempt changes a value', async () => {
    for (const who of [await asTa(), await asReception(), await asInterviewer()]) {
      expect((await request(app).get('/api/settings').set(who)).status).toBe(403);
      expect((await request(app).put('/api/settings').set(who).send({ waitingThresholdMinutes: 5 })).status).toBe(403);
    }
    expect((await request(app).put('/api/settings').send({ waitingThresholdMinutes: 5 })).status).toBe(401);
    expect(await value('waitingThresholdMinutes')).toBe(15);
  });

  it('every signed-in role can read the display settings, which hold nothing sensitive', async () => {
    for (const who of [await asAdmin(), await asTa(), await asReception(), await asInterviewer()]) {
      const res = await request(app).get('/api/settings/public').set(who);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ timezone: 'Asia/Kolkata', waitingThresholdMinutes: 15, receptionCanAddWalkIns: false });
    }
    expect((await request(app).get('/api/settings/public')).status).toBe(401);
  });

  it('SET-10: each change is audited with the old value, new value and who made it; unchanged values are not', async () => {
    const res = await put({ waitingThresholdMinutes: 20, noShowGraceMinutes: 30, receptionCanAddWalkIns: true });
    expect(res.body.changed).toEqual(['waitingThresholdMinutes', 'receptionCanAddWalkIns']);
    const rows = db.prepare("SELECT entity_id, field, old_value, new_value, performed_by, action FROM audit_logs WHERE entity_type = 'Setting' ORDER BY id").all() as any[];
    expect(rows).toEqual([
      { entity_id: 'waiting_threshold_minutes', field: 'waiting_threshold_minutes', old_value: '15', new_value: '20', performed_by: userId('admin@ta-ims.local'), action: 'UPDATE' },
      { entity_id: 'reception_can_add_walkins', field: 'reception_can_add_walkins', old_value: 'false', new_value: 'true', performed_by: userId('admin@ta-ims.local'), action: 'UPDATE' },
    ]);
    await put({ waitingThresholdMinutes: 20 });
    expect(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE entity_type = 'Setting'").get()).toEqual({ n: 2 });
    expect((await get()).find((s) => s.field === 'waitingThresholdMinutes').updatedAt).toMatch(/Z$/);
  });
});

describe('request shape', () => {
  it('rejects an empty body and unknown fields', async () => {
    expect((await put({})).status).toBe(400);
    const extra = await put({ waitingThresholdMinutes: 12, password_hash: 'x', jwtSecret: 'y' });
    expect(extra.status).toBe(400);
    expect(await value('waitingThresholdMinutes')).toBe(15);
  });

  it('is all-or-nothing: one invalid field means none are applied', async () => {
    const res = await put({ waitingThresholdMinutes: 12, noShowGraceMinutes: -3 });
    expect(res.status).toBe(400);
    expect(await value('waitingThresholdMinutes')).toBe(15);
    expect(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE entity_type = 'Setting'").get()).toEqual({ n: 0 });
  });

  it('can change several settings in one request and returns the new list', async () => {
    const res = await put({ timezone: 'UTC', waitingThresholdMinutes: 25, receptionCanAddWalkIns: true, noShowGraceMinutes: 45 });
    expect(res.body.settings.map((s: any) => s.value)).toEqual(['UTC', 25, true, 45]);
  });
});
