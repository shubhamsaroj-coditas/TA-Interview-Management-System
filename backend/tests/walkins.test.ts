import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';
import { registerWalkIn } from '../src/services/walkInService.js';
import type { AuthUser } from '../src/security/auth.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;

async function token(email: string, password = PW) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { Authorization: `Bearer ${res.body.accessToken}` };
}
const asAdmin = () => token('admin@ta-ims.local', 'Admin#Test1');
const asTa = () => token('ta@ta-ims.local');
const asReception = () => token('reception@ta-ims.local');
const asInterviewer = () => token('interviewer@ta-ims.local');
const setReception = (on: boolean) => db.prepare(`INSERT INTO app_settings (setting_key, value) VALUES ('reception_can_add_walkins', ?) ON CONFLICT(setting_key) DO UPDATE SET value = excluded.value`).run(String(on));
const interviewerId = (name: string) => (db.prepare('SELECT id FROM interviewers WHERE name = ?').get(name) as { id: number }).id;

/** Demo interviews sit at fixed times of day, so tests that depend on being free use their own people and candidates. */
let seq = 0;
const freshInterviewer = (name: string) => Number(db.prepare('INSERT INTO interviewers (employee_id, name, email) VALUES (?,?,?)').run(`T${++seq}${Date.now()}`, name, `${name.replace(/\W/g, '').toLowerCase()}${seq}@example.com`).lastInsertRowid);
const freshCandidate = (name: string, email: string, mobile: string) => Number(db.prepare(`INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position) VALUES (?,?,?,?,?, 'Tester')`).run(`CAN-T-${++seq}`, name, email, mobile, mobile.replace(/\D/g, '').slice(-10)).lastInsertRowid);

const body = (over: Record<string, unknown> = {}) => ({ fullName: 'Walter Hall', email: 'walter.hall@example.com', mobile: '+91 90000 12345', position: 'Support Engineer', ...over });
const post = async (over: Record<string, unknown> = {}, who?: { Authorization: string }) => request(app).post('/api/walk-ins').set(who ?? (await asAdmin())).send(body(over));
const trackingRows = async (who?: { Authorization: string }) => (await request(app).get('/api/tracking?size=100').set(who ?? (await asAdmin()))).body.content as any[];

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});

describe('WLK-01..07: registering a walk-in', () => {
  it('WLK-01/02: creates a new candidate, records arrival automatically, status Arrived', async () => {
    const before = Date.now();
    const res = await post();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'ARRIVED', interviewId: null, wasExpected: false, candidate: { existing: false, fullName: 'Walter Hall' } });
    expect(res.body.candidate.code).toMatch(/^CAN-\d{4}-\d{5}$/);
    const t = Date.parse(res.body.arrivedAt);
    expect(t).toBeGreaterThanOrEqual(before - 1000);
    expect(t).toBeLessThanOrEqual(Date.now() + 1000);
    const c = db.prepare('SELECT source, mobile_normalized m FROM candidates WHERE id = ?').get(res.body.candidate.id);
    expect(c).toEqual({ source: 'Walk-in', m: '9000012345' });
  });

  it('WLK-03: appears in the entry/exit dashboard immediately, flagged as a walk-in', async () => {
    const res = await post();
    const row = (await trackingRows()).find((r) => r.candidateCode === res.body.candidate.code);
    expect(row).toMatchObject({ status: 'ARRIVED', isWalkIn: true, addedBy: 'System Administrator' });
    expect(row.entryTime).toBe(res.body.arrivedAt);
  });

  it('WLK-06: ignores any arrival time sent by the client', async () => {
    const res = await post({ arrivalTime: '2020-01-01T00:00:00.000Z', arrivedAt: '2020-01-01T00:00:00.000Z' });
    expect(res.status).toBe(201);
    expect(res.body.arrivedAt.startsWith('2020')).toBe(false);
  });

  it('WLK-07: reports required and invalid fields', async () => {
    const empty = await request(app).post('/api/walk-ins').set(await asAdmin()).send({});
    expect(empty.status).toBe(400);
    expect(empty.body.details.map((d: any) => d.field)).toEqual(expect.arrayContaining(['fullName', 'email', 'mobile', 'position']));
    expect((await post({ email: 'bad' })).status).toBe(400);
    expect((await post({ mobile: '12' })).status).toBe(400);
    expect((await post({ panelIds: [1] })).status).toBe(400); // panel without interviewer
    expect(db.prepare(`SELECT COUNT(*) n FROM candidates WHERE full_name = 'Walter Hall'`).get()).toEqual({ n: 0 });
  });
});

describe('WLK-04/05/17: existing candidates', () => {
  it('WLK-04: reuses the candidate found by email, in any letter case, without creating another', async () => {
    freshCandidate('Pre Existing', 'pre.existing@example.com', '9111100001');
    const count = (db.prepare('SELECT COUNT(*) n FROM candidates').get() as any).n;
    const res = await post({ fullName: 'Someone Else', email: 'PRE.existing@example.com', mobile: '9111100000' });
    expect(res.status).toBe(201);
    expect(res.body.candidate).toMatchObject({ existing: true, fullName: 'Pre Existing' });
    expect((db.prepare('SELECT COUNT(*) n FROM candidates').get() as any).n).toBe(count);
  });

  it('WLK-05: reuses the candidate found by mobile in another format', async () => {
    const id = freshCandidate('Mobile Match', 'mobile.match@example.com', '9876500055');
    const res = await post({ email: 'new.address@example.com', mobile: '+91 98765 00055' });
    expect(res.status).toBe(201);
    expect(res.body.candidate).toMatchObject({ existing: true, id });
  });

  it('refuses when the email and mobile belong to two different people', async () => {
    freshCandidate('Person One', 'person.one@example.com', '9500000001');
    freshCandidate('Person Two', 'person.two@example.com', '9500000002');
    const res = await post({ email: 'person.one@example.com', mobile: '9500000002' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/email belongs to Person One/);
  });

  it('the match endpoint tells the form about an existing candidate (name, ID, position only)', async () => {
    freshCandidate('Match Me', 'match.me@example.com', '9600000001');
    const res = await request(app).get('/api/walk-ins/match?email=match.me@example.com').set(await asAdmin());
    expect(Object.keys(res.body.candidate).sort()).toEqual(['code', 'fullName', 'id', 'position']);
    expect((await request(app).get('/api/walk-ins/match?email=nobody@example.com&mobile=9000000000').set(await asAdmin())).body.candidate).toBeNull();
    expect((await request(app).get('/api/walk-ins/match?email=match.me@example.com').set(await asTa())).status).toBe(403);
  });

  it('WLK-17: a candidate already checked in today gets no second visit', async () => {
    const first = await post();
    const again = await post();
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/already checked in today/);
    expect(db.prepare('SELECT COUNT(*) n FROM candidate_attendance WHERE candidate_id = ?').get(first.body.candidate.id)).toEqual({ n: 1 });
  });

  it('a candidate expected today is checked in on their own visit, not duplicated', async () => {
    const id = freshCandidate('Expected Today', 'expected.today@example.com', '9700000001');
    const lead = freshInterviewer('Lead One');
    db.prepare(`INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, mode, status) VALUES (?, 'R1', ?, ?, 60, ?, 'OFFLINE', 'SCHEDULED')`)
      .run(id, lead, new Date(Date.now() + 10 * 60_000).toISOString(), new Date(Date.now() + 70 * 60_000).toISOString());
    const row = (await trackingRows()).find((r) => r.candidateName === 'Expected Today');
    expect(row.status).toBe('EXPECTED');
    const res = await post({ fullName: 'Expected Today', email: 'expected.today@example.com', mobile: '9700000001' });
    expect(res.status).toBe(201);
    expect(res.body.wasExpected).toBe(true);
    const after = (await trackingRows()).filter((r) => r.candidateName === 'Expected Today');
    expect(after).toHaveLength(1);
    expect(after[0].status).toBe('ARRIVED');
  });
});

describe('WLK-08/09/10: interviewer and panel', () => {
  it('WLK-09: works without an interviewer, so TA can schedule later', async () => {
    const res = await post();
    expect(res.body.interviewId).toBeNull();
    expect((await request(app).get(`/api/candidates/${res.body.candidate.id}/interviews`).set(await asTa())).body).toEqual([]);
  });

  it('books a round for the next few minutes when an interviewer is chosen', async () => {
    const res = await post({ interviewerId: freshInterviewer('Lead Two'), panelIds: [freshInterviewer('Panel Two')], round: 'Screening', notes: 'Came for the open role' });
    expect(res.status).toBe(201);
    const i = db.prepare('SELECT round_name r, scheduled_start s, is_walk_in w, status, notes FROM interviews WHERE id = ?').get(res.body.interviewId) as any;
    expect(i).toMatchObject({ r: 'Screening', w: 1, status: 'SCHEDULED', notes: 'Came for the open role' });
    const lead = Date.parse(i.s) - Date.now();
    expect(lead).toBeGreaterThan(4 * 60_000);
    expect(lead).toBeLessThan(11 * 60_000);
    expect(db.prepare('SELECT COUNT(*) n FROM interview_panel_members WHERE interview_id = ?').get(res.body.interviewId)).toEqual({ n: 1 });
    expect((await request(app).get(`/api/candidates/${res.body.candidate.id}/interviews`).set(await asTa())).body).toHaveLength(1);
  });

  it('WLK-08: reports a conflict and leaves nothing behind', () => {
    const admin = db.prepare(`SELECT id, email, full_name AS fullName FROM users WHERE email = 'admin@ta-ims.local'`).get() as any;
    const user: AuthUser = { id: admin.id, email: admin.email, fullName: admin.fullName, roles: ['ADMIN'] };
    const now = new Date();
    const meera = freshInterviewer('Meera Two');
    registerWalkIn(db, user, { fullName: 'First Walker', email: 'first@example.com', mobile: '9100000001', position: 'Dev', interviewerId: meera, panelIds: [] }, now);
    const candidates = (db.prepare('SELECT COUNT(*) n FROM candidates').get() as any).n;
    const visits = (db.prepare('SELECT COUNT(*) n FROM candidate_attendance').get() as any).n;
    expect(() => registerWalkIn(db, user, { fullName: 'Second Walker', email: 'second@example.com', mobile: '9100000002', position: 'Dev', interviewerId: meera, panelIds: [] }, now)).toThrow(/Meera Two is already booked/);
    expect((db.prepare('SELECT COUNT(*) n FROM candidates').get() as any).n).toBe(candidates);
    expect((db.prepare('SELECT COUNT(*) n FROM candidate_attendance').get() as any).n).toBe(visits);
  });

  it('rejects an unknown or inactive interviewer', async () => {
    expect((await post({ interviewerId: 9999 })).status).toBe(400);
  });
});

describe('WLK-11/12/13/14: flag and permissions', () => {
  it('WLK-11: the walk-in flag is on the visit and the interview, and the list shows only walk-ins', async () => {
    const a = await post({ interviewerId: freshInterviewer('Anita Two') });
    const list = await request(app).get('/api/walk-ins').set(await asTa());
    expect(list.status).toBe(200);
    expect(list.body.totalElements).toBe(1);
    expect(list.body.content[0]).toMatchObject({ candidateName: 'Walter Hall', status: 'ARRIVED', interviewCount: 1, interviewerName: 'Anita Two', addedBy: 'System Administrator' });
    expect(db.prepare('SELECT is_walk_in w FROM candidate_attendance WHERE id = ?').get(a.body.visitId)).toEqual({ w: 1 });
  });

  it('WLK-16: lists walk-ins in the date range only, with search and pagination', async () => {
    await post();
    await post({ fullName: 'Xena Yu', email: 'xena@example.com', mobile: '9222233334' });
    const ta = await asTa();
    expect((await request(app).get('/api/walk-ins?size=1&page=2').set(ta)).body).toMatchObject({ totalElements: 2, totalPages: 2 });
    expect((await request(app).get('/api/walk-ins?q=xena').set(ta)).body.totalElements).toBe(1);
    expect((await request(app).get('/api/walk-ins?from=2020-01-01&to=2020-01-31').set(ta)).body.totalElements).toBe(0);
    expect((await request(app).get('/api/walk-ins?from=bad').set(ta)).status).toBe(400);
    expect((await request(app).get('/api/walk-ins').set(await asInterviewer())).status).toBe(403);
    expect((await request(app).get('/api/walk-ins')).status).toBe(401);
  });

  it('WLK-12: Reception is blocked while the setting is off (API and permission flag)', async () => {
    const rec = await asReception();
    expect((await request(app).get('/api/walk-ins/permission').set(rec)).body).toEqual({ canAdd: false });
    expect((await post({}, rec)).status).toBe(403);
    expect((await request(app).get('/api/walk-ins/match?email=a@b.co').set(rec)).status).toBe(403);
    expect(db.prepare(`SELECT COUNT(*) n FROM candidates WHERE full_name = 'Walter Hall'`).get()).toEqual({ n: 0 });
  });

  it('WLK-13: Reception can add once the setting is on, and the audit log records who', async () => {
    setReception(true);
    const rec = await asReception();
    expect((await request(app).get('/api/walk-ins/permission').set(rec)).body).toEqual({ canAdd: true });
    const res = await post({}, rec);
    expect(res.status).toBe(201);
    expect((await trackingRows(rec)).find((r) => r.candidateCode === res.body.candidate.code)).toMatchObject({ addedBy: 'Priya Sharma' });
    expect(db.prepare(`SELECT COUNT(*) n FROM audit_logs WHERE action = 'WALK_IN'`).get()).toEqual({ n: 1 });
    setReception(false);
    expect((await post({ email: 'other@example.com', mobile: '9333300000' }, rec)).status).toBe(403); // takes effect at once
  });

  it('WLK-14: TA and Interviewer can never add, whatever the setting', async () => {
    setReception(true);
    expect((await request(app).get('/api/walk-ins/permission').set(await asTa())).body).toEqual({ canAdd: false });
    expect((await post({}, await asTa())).status).toBe(403);
    expect((await post({}, await asInterviewer())).status).toBe(403);
    expect((await request(app).post('/api/walk-ins').send(body())).status).toBe(401);
  });
});
