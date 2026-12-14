import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';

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
const asInterviewer = () => token('interviewer@ta-ims.local'); // linked to Anita Rao
const idOf = (name: string) => (db.prepare('SELECT id FROM interviewers WHERE name = ?').get(name) as { id: number }).id;

const body = (over: Record<string, unknown> = {}) => ({ employeeId: 'E20001', name: 'Rhea Kapur', email: 'rhea.kapur@example.com', contact: '+91 98111 22233', designation: 'Tech Lead', skills: ['React', 'Testing'], ...over });
const create = async (over: Record<string, unknown> = {}, who?: { Authorization: string }) => request(app).post('/api/interviewers').set(who ?? (await asAdmin())).send(body(over));
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const addInterview = (candidate: string, lead: number, startOffsetMs: number, status = 'SCHEDULED', panel: number[] = []) => {
  const cid = (db.prepare('SELECT id FROM candidates WHERE full_name = ?').get(candidate) as { id: number }).id;
  const id = Number(db.prepare(`INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, mode, status) VALUES (?, ?, ?, ?, 60, ?, 'OFFLINE', ?)`)
    .run(cid, `Round for ${candidate}`, lead, iso(startOffsetMs), iso(startOffsetMs + 3_600_000), status).lastInsertRowid);
  for (const p of panel) db.prepare('INSERT INTO interview_panel_members (interview_id, interviewer_id) VALUES (?,?)').run(id, p);
  return id;
};
const freshInterviewer = (name: string) => Number(db.prepare('INSERT INTO interviewers (employee_id, name, email) VALUES (?,?,?)').run(`F${Date.now()}${Math.random()}`.slice(0, 20), name, `${name.replace(/\W/g, '')}@example.com`).lastInsertRowid);

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});

describe('INT-01..04: creating', () => {
  it('INT-01: creates an interviewer with skills as a list, and returns it', async () => {
    const res = await create({ skills: ['React', ' Testing ', 'react', ''] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ employeeId: 'E20001', name: 'Rhea Kapur', email: 'rhea.kapur@example.com', designation: 'Tech Lead', status: 'ACTIVE', skills: ['React', 'Testing'], upcomingCount: 0, userId: null });
    expect(db.prepare(`SELECT COUNT(*) n FROM audit_logs WHERE entity_type='Interviewer' AND action='CREATE'`).get()).toEqual({ n: 1 });
  });

  it('INT-02/04: reports required fields, a bad email and bad skills', async () => {
    const empty = await request(app).post('/api/interviewers').set(await asAdmin()).send({});
    expect(empty.status).toBe(400);
    expect(empty.body.details.map((d: any) => d.field)).toEqual(expect.arrayContaining(['employeeId', 'name', 'email']));
    expect((await create({ email: 'nope' })).status).toBe(400);
    expect((await create({ employeeId: 'has space' })).status).toBe(400);
    expect((await create({ contact: '12' })).status).toBe(400);
    expect((await create({ skills: ['a,b'] })).status).toBe(400);
    expect((await create({ departmentId: 9999 })).status).toBe(400);
  });

  it('INT-03: employee ID and email are unique (case-insensitive), and the message names the owner', async () => {
    await create();
    const dupId = await create({ employeeId: 'e20001', email: 'other@example.com' });
    expect(dupId.status).toBe(409);
    expect(dupId.body.details[0]).toMatchObject({ field: 'employeeId' });
    expect(dupId.body.message).toMatch(/Rhea Kapur/);
    const dupEmail = await create({ employeeId: 'E20002', email: 'RHEA.kapur@example.com' });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.details[0]).toMatchObject({ field: 'email' });
  });
});

describe('INT-05..10: editing, status, skills, search', () => {
  it('INT-05: edits with one audit entry per changed field; unchanged saves are fine', async () => {
    const c = (await create()).body;
    const res = await request(app).put(`/api/interviewers/${c.id}`).set(await asTa()).send(body({ designation: 'Principal Engineer', skills: ['React'] }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ designation: 'Principal Engineer', skills: ['React'] });
    const log = db.prepare(`SELECT field, old_value o, new_value n FROM audit_logs WHERE entity_type='Interviewer' AND action='UPDATE' ORDER BY id`).all();
    expect(log).toEqual([{ field: 'designation', o: 'Tech Lead', n: 'Principal Engineer' }, { field: 'skills', o: 'React,Testing', n: 'React' }]);
    expect((await request(app).put(`/api/interviewers/${c.id}`).set(await asTa()).send(body({ designation: 'Principal Engineer', skills: ['React'] }))).status).toBe(200);
    expect((await request(app).put(`/api/interviewers/${idOf('Vikram Singh')}`).set(await asTa()).send(body())).status).toBe(409); // takes E20001's ID? only if it exists
  });

  it('INT-06/09: deactivates and reactivates, with audit', async () => {
    const id = freshInterviewer('Idle Person');
    const off = await request(app).patch(`/api/interviewers/${id}/status`).set(await asAdmin()).send({ active: false });
    expect(off.status).toBe(200);
    expect(off.body.status).toBe('INACTIVE');
    expect((await request(app).patch(`/api/interviewers/${id}/status`).set(await asAdmin()).send({ active: true })).body.status).toBe('ACTIVE');
    expect(db.prepare(`SELECT action FROM audit_logs WHERE entity_type='Interviewer' AND action IN ('ACTIVATE','DEACTIVATE') ORDER BY id`).all()).toEqual([{ action: 'DEACTIVATE' }, { action: 'ACTIVATE' }]);
    expect((await request(app).patch(`/api/interviewers/${id}/status`).set(await asAdmin()).send({})).status).toBe(400);
  });

  it('INT-07: an inactive interviewer disappears from the pick list and cannot be assigned', async () => {
    const id = freshInterviewer('Gone Person');
    await request(app).patch(`/api/interviewers/${id}/status`).set(await asAdmin()).send({ active: false });
    const ta = await asTa();
    expect((await request(app).get('/api/lookups/interviewers').set(ta)).body.some((p: any) => p.id === id)).toBe(false);
    const cand = (db.prepare(`SELECT id FROM candidates WHERE full_name = 'Tara Bansal'`).get() as any).id;
    const res = await request(app).post('/api/interviews').set(ta).send({ candidateId: cand, round: 'R', interviewerId: id, panelIds: [], start: iso(30 * 86_400_000), durationMin: 60, mode: 'OFFLINE', room: 'A' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toMatch(/inactive/);
  });

  it('INT-08: deactivating someone with upcoming interviews needs confirmation, and lists them', async () => {
    const id = freshInterviewer('Busy Person');
    addInterview('Tara Bansal', id, 3 * 86_400_000);
    const first = await request(app).patch(`/api/interviewers/${id}/status`).set(await asAdmin()).send({ active: false });
    expect(first.status).toBe(409);
    expect(first.body.message).toMatch(/1 upcoming interview/);
    expect(first.body.details[0].message).toMatch(/Tara Bansal/);
    expect((await request(app).get(`/api/interviewers/${id}`).set(await asAdmin())).body.status).toBe('ACTIVE');
    const ok = await request(app).patch(`/api/interviewers/${id}/status`).set(await asAdmin()).send({ active: false, acknowledge: true });
    expect(ok.body).toMatchObject({ status: 'INACTIVE', upcomingCount: 1 }); // keeps the interview until TA reschedules
  });

  it('INT-10/11: searches and filters by name, ID, department, status and skill (whole skill, any case)', async () => {
    const ta = await asTa();
    const names = async (qs: string) => (await request(app).get(`/api/interviewers?${qs}&sort=name,asc`).set(ta)).body.content.map((p: any) => p.name);
    expect(await names('q=vikram')).toEqual(['Vikram Singh']);
    expect(await names('q=E10003')).toEqual(['Meera Nair']);
    expect(await names('skill=angular')).toEqual(['Vikram Singh']);
    expect(await names('skill=Java')).toEqual(['Anita Rao']);
    expect(await names('skill=Jav')).toEqual([]); // whole skills only
    expect(await names('skill=system design')).toEqual(['Anita Rao']);
    const hr = (db.prepare(`SELECT id FROM departments WHERE name = 'Human Resources'`).get() as any).id;
    expect(await names(`departmentId=${hr}`)).toEqual(['Meera Nair']);
    await request(app).patch(`/api/interviewers/${idOf('Sanjay Kulkarni')}/status`).set(await asAdmin()).send({ active: false, acknowledge: true });
    expect(await names('status=INACTIVE')).toEqual(['Sanjay Kulkarni']);
    expect((await request(app).get('/api/interviewers/skills').set(ta)).body).toEqual(expect.arrayContaining(['Angular', 'Audit', 'Java']));
    const page = await request(app).get('/api/interviewers?size=2&page=2&sort=name,asc').set(ta);
    expect(page.body).toMatchObject({ page: 2, size: 2, totalElements: 4, totalPages: 2 });
  });
});

describe('INT-12..15: availability, upcoming, history, panel', () => {
  it('INT-12: availability shows busy and free time on a day', async () => {
    const id = idOf('Meera Nair');
    const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10); // demo data books Meera's HR Round that day (15:30 local)
    const res = await request(app).get(`/api/interviewers/${id}/availability?date=${day}`).set(await asTa());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ interviewerId: id, active: true, date: day });
    expect(res.body.busy.map((b: any) => b.candidateName)).toEqual(['Kabir Joshi']);
    expect(res.body.free).toHaveLength(2); // before and after the booking
    expect(res.body.free[0].end).toBe(res.body.busy[0].start);
    expect(res.body.free[1].start).toBe(res.body.busy[0].end);
    const empty = await request(app).get(`/api/interviewers/${idOf('Sanjay Kulkarni')}/availability?date=${new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10)}`).set(await asTa());
    expect(empty.body.busy).toEqual([]);
    expect(empty.body.free).toHaveLength(1);
    expect((await request(app).get(`/api/interviewers/${id}/availability?date=bad`).set(await asTa())).status).toBe(400);
    expect((await request(app).get(`/api/interviewers/9999/availability?date=${day}`).set(await asTa())).status).toBe(404);
  });

  it('INT-13/14/15: upcoming and completed come only from this person, as lead or panel member', async () => {
    const a = freshInterviewer('Lead A');
    const b = freshInterviewer('Panel B');
    const c = freshInterviewer('Other C');
    addInterview('Tara Bansal', a, 2 * 86_400_000, 'SCHEDULED', [b, c]);          // upcoming; b and c on panel
    addInterview('Dev Malhotra', a, 4 * 86_400_000);                              // upcoming
    addInterview('Saanvi Iyer', a, -5 * 86_400_000, 'COMPLETED');                 // done
    addInterview('Arjun Nambiar', a, -3 * 86_400_000, 'CANCELLED');               // neither
    addInterview('Kabir Joshi', c, 3 * 86_400_000);                               // someone else's
    const ta = await asTa();
    const up = (await request(app).get(`/api/interviewers/${a}/interviews?type=upcoming`).set(ta)).body;
    expect(up.content.map((r: any) => [r.candidateName, r.role])).toEqual([['Tara Bansal', 'LEAD'], ['Dev Malhotra', 'LEAD']]); // soonest first
    const done = (await request(app).get(`/api/interviewers/${a}/interviews?type=completed`).set(ta)).body;
    expect(done.content.map((r: any) => r.candidateName)).toEqual(['Saanvi Iyer']);
    const panelView = (await request(app).get(`/api/interviewers/${b}/interviews`).set(ta)).body;
    expect(panelView.content.map((r: any) => [r.candidateName, r.role])).toEqual([['Tara Bansal', 'PANEL']]);
    expect((await request(app).get(`/api/interviewers/${c}/interviews`).set(ta)).body.totalElements).toBe(2); // panel on one, lead on one
    expect((await request(app).get(`/api/interviewers/${a}`).set(ta)).body.upcomingCount).toBe(2);
  });

  it('INT-15: several panel members can be assigned through scheduling', async () => {
    const [lead, p1, p2] = [freshInterviewer('L'), freshInterviewer('P1'), freshInterviewer('P2')];
    const cand = (db.prepare(`SELECT id FROM candidates WHERE full_name = 'Tara Bansal'`).get() as any).id;
    const res = await request(app).post('/api/interviews').set(await asTa()).send({ candidateId: cand, round: 'Panel', interviewerId: lead, panelIds: [p1, p2], start: iso(20 * 86_400_000), durationMin: 60, mode: 'OFFLINE', room: 'B' });
    expect(res.status).toBe(201);
    expect(db.prepare('SELECT COUNT(*) n FROM interview_panel_members WHERE interview_id = ?').get(res.body.id)).toEqual({ n: 2 });
  });
});

describe('INT-16/17/18: access and linking', () => {
  it('INT-16: Reception and Interviewers cannot manage or list', async () => {
    for (const who of [await asReception(), await asInterviewer()]) {
      expect((await request(app).post('/api/interviewers').set(who).send(body())).status).toBe(403);
      expect((await request(app).put(`/api/interviewers/${idOf('Anita Rao')}`).set(who).send(body())).status).toBe(403);
      expect((await request(app).patch(`/api/interviewers/${idOf('Anita Rao')}/status`).set(who).send({ active: false })).status).toBe(403);
      expect((await request(app).get('/api/interviewers').set(who)).status).toBe(403);
    }
    expect((await request(app).get('/api/interviewers')).status).toBe(401);
  });

  it('INT-17: an interviewer can read only their own record, availability, schedule and history', async () => {
    const me = await asInterviewer();
    const mine = idOf('Anita Rao');
    const other = idOf('Vikram Singh');
    const day = new Date().toISOString().slice(0, 10);
    expect((await request(app).get(`/api/interviewers/${mine}`).set(me)).status).toBe(200);
    expect((await request(app).get(`/api/interviewers/${mine}/interviews?type=upcoming`).set(me)).status).toBe(200);
    expect((await request(app).get(`/api/interviewers/${mine}/availability?date=${day}`).set(me)).status).toBe(200);
    for (const path of [`/${other}`, `/${other}/interviews`, `/${other}/availability?date=${day}`]) {
      expect((await request(app).get(`/api/interviewers${path}`).set(me)).status).toBe(403);
    }
    expect((await request(app).get(`/api/interviewers/${other}`).set(await asReception())).status).toBe(403);
  });

  it('INT-18: Admin links a user account; only interviewer-role users, once each', async () => {
    const admin = await asAdmin();
    const c = (await create()).body;
    // a user with the Interviewer role and no interviewer record
    const roleId = (db.prepare(`SELECT id FROM roles WHERE name = 'INTERVIEWER'`).get() as any).id;
    const uid = Number(db.prepare(`INSERT INTO users (full_name, email, password_hash) VALUES ('Rhea Login', 'rhea.login@ta-ims.local', 'x')`).run().lastInsertRowid);
    db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?,?)').run(uid, roleId);
    const options = (await request(app).get('/api/interviewers/linkable-users').set(admin)).body;
    expect(options.map((u: any) => u.email)).toEqual(['rhea.login@ta-ims.local']); // Anita's login is already linked
    expect((await request(app).get('/api/interviewers/linkable-users').set(await asTa())).status).toBe(403);

    expect((await request(app).put(`/api/interviewers/${c.id}`).set(await asTa()).send(body({ userId: uid }))).status).toBe(403); // TA cannot link
    const linked = await request(app).put(`/api/interviewers/${c.id}`).set(admin).send(body({ userId: uid }));
    expect(linked.status).toBe(200);
    expect(linked.body).toMatchObject({ userId: uid, userEmail: 'rhea.login@ta-ims.local' });
    // a second record cannot take the same login; a non-interviewer user is refused
    const second = (await create({ employeeId: 'E20002', email: 'second@example.com' })).body;
    const clash = await request(app).put(`/api/interviewers/${second.id}`).set(admin).send(body({ employeeId: 'E20002', email: 'second@example.com', userId: uid }));
    expect(clash.status).toBe(400);
    expect(JSON.stringify(clash.body)).toMatch(/already linked to Rhea Kapur/);
    const taUser = (db.prepare(`SELECT id FROM users WHERE email = 'ta@ta-ims.local'`).get() as any).id;
    expect((await request(app).put(`/api/interviewers/${second.id}`).set(admin).send(body({ employeeId: 'E20002', email: 'second@example.com', userId: taUser }))).status).toBe(400);
    // the linked person can now log in and sees their own record
    db.prepare(`UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE email = 'ta@ta-ims.local') WHERE id = ?`).run(uid);
    const them = await token('rhea.login@ta-ims.local');
    expect((await request(app).get(`/api/interviewers/${c.id}`).set(them)).status).toBe(200);
    // unlinking
    expect((await request(app).put(`/api/interviewers/${c.id}`).set(admin).send(body({ userId: null }))).body.userId).toBeNull();
  });
});
