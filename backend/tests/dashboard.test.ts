import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';
import { localDayRange } from '../src/utils/time.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;

/**
 * Known demo data (see src/db/demoData.ts). Today: 7 interviews
 *  - Completed 1, In progress 1, Scheduled 3 (one already arrived), Cancelled 1, No-show 1
 * Upcoming: 3. Yesterday: 1 (must be ignored). Entry times today: 4 (3 interview candidates + 1 walk-in).
 */
beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});

async function token(email: string, password = PW): Promise<{ Authorization: string }> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}
const asAdmin = () => token('admin@ta-ims.local', 'Admin#Test1');
const asTa = () => token('ta@ta-ims.local');
const asReception = () => token('reception@ta-ims.local');
const asInterviewer = () => token('interviewer@ta-ims.local');

describe('DSH1-01..08: summary cards', () => {
  it('counts each card from real data', async () => {
    const res = await request(app).get('/api/dashboard/summary').set(await asTa());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      todaysInterviews: 7,
      upcomingInterviews: 3,
      completedInterviews: 1,
      interviewsInProgress: 1,
      candidatesArrived: 4,
      candidatesYetToArrive: 2,
      cancelledInterviews: 1,
      noShowCandidates: 1,
      timezone: 'Asia/Kolkata',
    });
  });

  it('ignores yesterday and shows the same numbers to Admin and Reception', async () => {
    const admin = await request(app).get('/api/dashboard/summary').set(await asAdmin());
    const reception = await request(app).get('/api/dashboard/summary').set(await asReception());
    expect(admin.body.todaysInterviews).toBe(7); // yesterday's completed interview is not counted
    expect(reception.body).toEqual(admin.body);
  });

  it('DSH1-22: shows zeros when nothing is scheduled', async () => {
    const empty = bootstrapDatabase({ adminPassword: 'Admin#Test1' });
    const emptyApp = createApp({ db: empty.db });
    const login = await request(emptyApp).post('/api/auth/login').send({ email: 'admin@ta-ims.local', password: 'Admin#Test1' });
    const res = await request(emptyApp).get('/api/dashboard/summary').set({ Authorization: `Bearer ${login.body.accessToken}` });
    expect(Object.entries(res.body).filter(([k]) => !['date', 'timezone'].includes(k)).every(([, v]) => v === 0)).toBe(true);
    const list = await request(emptyApp).get('/api/dashboard/interviews').set({ Authorization: `Bearer ${login.body.accessToken}` });
    expect(list.body).toMatchObject({ content: [], totalElements: 0 });
  });

  it('DSH1-09: cards follow a cancellation', async () => {
    const ta = await asTa();
    const before = (await request(app).get('/api/dashboard/summary').set(ta)).body;
    const list = await request(app).get('/api/dashboard/interviews?status=SCHEDULED').set(ta);
    const notArrived = list.body.content.find((r: any) => r.candidateName === 'Isha Reddy'); // expected, not arrived
    const res = await request(app).post(`/api/interviews/${notArrived.id}/cancel`).set(ta).send({ reason: 'Candidate asked to move' });
    expect(res.status).toBe(200);
    const after = (await request(app).get('/api/dashboard/summary').set(ta)).body;
    expect(after.cancelledInterviews).toBe(before.cancelledInterviews + 1);
    expect(after.candidatesYetToArrive).toBe(before.candidatesYetToArrive - 1);
    expect(after.todaysInterviews).toBe(before.todaysInterviews);
  });

  it('uses the configured timezone for what "today" means', () => {
    // 20:00 UTC on 14 Dec is already 15 Dec in India, so "today" starts at 18:30 UTC the day before.
    const range = localDayRange('Asia/Kolkata', new Date('2026-12-14T20:00:00.000Z'));
    expect(range).toEqual({ date: '2026-12-15', startUtc: '2026-12-14T18:30:00.000Z', endUtc: '2026-12-15T18:30:00.000Z' });
    expect(localDayRange('UTC', new Date('2026-12-14T20:00:00.000Z')).date).toBe('2026-12-14');
  });
});

describe('DSH1-10..14: schedule table', () => {
  it('returns every column for today, sorted by time, with panel members', async () => {
    const res = await request(app).get('/api/dashboard/interviews?scope=today&size=50').set(await asTa());
    expect(res.status).toBe(200);
    expect(res.body.totalElements).toBe(7);
    const times = res.body.content.map((r: any) => r.scheduledStart);
    expect([...times].sort()).toEqual(times);
    const row = res.body.content.find((r: any) => r.candidateName === 'Diya Patel');
    expect(row).toMatchObject({
      candidateCode: expect.stringMatching(/^CAN-\d{4}-\d{5}$/),
      contactNumber: '9876510002',
      position: 'Backend Engineer',
      department: 'Engineering',
      round: 'Technical Round 1',
      interviewerName: 'Vikram Singh',
      mode: 'OFFLINE',
      status: 'IN_PROGRESS',
    });
    expect(row.scheduledStart).toMatch(/Z$/);
    expect([...row.panelMembers].sort()).toEqual(['Anita Rao', 'Sanjay Kulkarni']);
  });

  it('lists upcoming Scheduled interviews after today', async () => {
    const res = await request(app).get('/api/dashboard/interviews?scope=upcoming').set(await asTa());
    expect(res.body.totalElements).toBe(3);
    expect(res.body.content.every((r: any) => r.status === 'SCHEDULED')).toBe(true);
    const today = localDayRange('Asia/Kolkata').endUtc;
    expect(res.body.content.every((r: any) => r.scheduledStart >= today)).toBe(true);
  });

  it('searches by name, candidate ID, phone and position', async () => {
    const ta = await asTa();
    const byName = await request(app).get('/api/dashboard/interviews?q=aarav').set(ta);
    expect(byName.body.content.map((r: any) => r.candidateName)).toEqual(['Aarav Mehta']);
    const code = byName.body.content[0].candidateCode;
    expect((await request(app).get(`/api/dashboard/interviews?q=${code}`).set(ta)).body.totalElements).toBe(1);
    expect((await request(app).get('/api/dashboard/interviews?q=9876510004').set(ta)).body.totalElements).toBe(1);
    expect((await request(app).get('/api/dashboard/interviews?q=Backend').set(ta)).body.totalElements).toBe(1);
    expect((await request(app).get('/api/dashboard/interviews?q=zzzz').set(ta)).body.totalElements).toBe(0);
  });

  it('filters by status, department, interviewer and mode, and combines filters', async () => {
    const ta = await asTa();
    const get = async (qs: string) => (await request(app).get(`/api/dashboard/interviews?${qs}`).set(ta)).body;
    expect((await get('status=CANCELLED')).totalElements).toBe(1);
    expect((await get('status=SCHEDULED')).totalElements).toBe(3);
    const eng = db.prepare("SELECT id FROM departments WHERE name='Engineering'").get() as { id: number };
    expect((await get(`departmentId=${eng.id}`)).totalElements).toBe(4); // Aarav, Diya, Kabir and Saanvi (no-show)
    const anita = db.prepare("SELECT id FROM interviewers WHERE name='Anita Rao'").get() as { id: number };
    expect((await get(`interviewerId=${anita.id}`)).totalElements).toBe(4); // interviewer or panel member
    expect((await get('mode=ONLINE')).totalElements).toBe(3);
    expect((await get(`mode=ONLINE&status=SCHEDULED`)).totalElements).toBe(2);
    expect((await get(`departmentId=${eng.id}&mode=ONLINE&status=SCHEDULED`)).totalElements).toBe(1);
  });

  it('paginates and sorts, and rejects bad parameters', async () => {
    const ta = await asTa();
    const page = await request(app).get('/api/dashboard/interviews?size=3&page=2&sort=candidateName,desc').set(ta);
    expect(page.body).toMatchObject({ page: 2, size: 3, totalElements: 7, totalPages: 3 });
    expect(page.body.content).toHaveLength(3);
    expect((await request(app).get('/api/dashboard/interviews?status=BOGUS').set(ta)).status).toBe(400);
    expect((await request(app).get('/api/dashboard/interviews?scope=yesterday').set(ta)).status).toBe(400);
  });

  it('requires sign-in', async () => {
    expect((await request(app).get('/api/dashboard/summary')).status).toBe(401);
    expect((await request(app).get('/api/dashboard/interviews')).status).toBe(401);
  });
});

describe('DSH1-15: candidate details', () => {
  it('shows interview and candidate details to staff', async () => {
    const ta = await asTa();
    const list = await request(app).get('/api/dashboard/interviews?q=Aarav').set(ta);
    const res = await request(app).get(`/api/dashboard/interviews/${list.body.content[0].id}`).set(ta);
    expect(res.status).toBe(200);
    expect(res.body.candidate).toMatchObject({ fullName: 'Aarav Mehta', email: 'aarav.mehta@example.com', mobile: '9876510001', totalExperienceYears: 6, source: 'LinkedIn' });
    expect(res.body).toMatchObject({ room: 'Room 3B', status: 'COMPLETED' });
    expect(res.body.actualStart).toMatch(/Z$/);
  });

  it('returns 404 for an unknown interview', async () => {
    expect((await request(app).get('/api/dashboard/interviews/9999').set(await asTa())).status).toBe(404);
  });
});

describe('DSH1-20: interviewers see only their own interviews', () => {
  it('limits counts to interviews where they are the interviewer or a panel member', async () => {
    const res = await request(app).get('/api/dashboard/summary').set(await asInterviewer());
    expect(res.body).toMatchObject({
      todaysInterviews: 4, // Aarav (lead), Diya (panel), Kabir (panel), Saanvi (lead, no-show)
      upcomingInterviews: 1,
      completedInterviews: 1,
      interviewsInProgress: 1,
      candidatesArrived: 3,
      candidatesYetToArrive: 0,
      cancelledInterviews: 0,
      noShowCandidates: 1,
    });
  });

  it('lists only their interviews and hides contact numbers', async () => {
    const res = await request(app).get('/api/dashboard/interviews?size=50').set(await asInterviewer());
    expect(res.body.totalElements).toBe(4);
    expect(res.body.content.every((r: any) => r.contactNumber === null)).toBe(true);
    const names = res.body.content.map((r: any) => r.candidateName).sort();
    expect(names).toEqual(['Aarav Mehta', 'Diya Patel', 'Kabir Joshi', 'Saanvi Iyer']);
  });

  it("does not reveal other interviewers' interviews or candidates' contact details", async () => {
    const admin = await asAdmin();
    const other = (await request(app).get('/api/dashboard/interviews?q=Isha').set(admin)).body.content[0]; // HR round, Meera
    const me = await asInterviewer();
    expect((await request(app).get(`/api/dashboard/interviews/${other.id}`).set(me)).status).toBe(404);

    const own = (await request(app).get('/api/dashboard/interviews?q=Aarav').set(me)).body.content[0];
    const detail = await request(app).get(`/api/dashboard/interviews/${own.id}`).set(me);
    expect(detail.status).toBe(200);
    expect(detail.body.candidate).toMatchObject({ fullName: 'Aarav Mehta', email: null, mobile: null, source: null, totalExperienceYears: 6 });
    expect(JSON.stringify(detail.body)).not.toMatch(/example\.com|98765/);
  });

  it('an interviewer account that is not linked to an interviewer sees nothing', async () => {
    const info = db.prepare("INSERT INTO users (full_name, email, password_hash) VALUES ('Unlinked', 'unlinked@test.local', (SELECT password_hash FROM users WHERE email='ta@ta-ims.local'))").run();
    db.prepare("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'INTERVIEWER'").run(info.lastInsertRowid);
    const res = await request(app).get('/api/dashboard/summary').set(await token('unlinked@test.local'));
    expect(res.body.todaysInterviews).toBe(0);
  });
});

describe('DSH1-18/19/21: cancel', () => {
  const scheduledId = async (name: string) => {
    const list = await request(app).get(`/api/dashboard/interviews?q=${encodeURIComponent(name)}`).set(await asAdmin());
    return list.body.content[0].id as number;
  };

  it('cancels with a reason, stores it and writes an audit entry', async () => {
    const id = await scheduledId('Arjun'); // today 17:00, Scheduled
    const res = await request(app).post(`/api/interviews/${id}/cancel`).set(await asTa()).send({ reason: '  Panel unavailable  ' });
    expect(res.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'Panel unavailable' });
    const row = db.prepare('SELECT status, cancel_reason r FROM interviews WHERE id = ?').get(id) as any;
    expect(row).toMatchObject({ status: 'CANCELLED', r: 'Panel unavailable' });
    const audit = db.prepare("SELECT * FROM audit_logs WHERE entity_type='Interview' AND action='CANCEL'").get() as any;
    expect(audit).toMatchObject({ entity_id: String(id), old_value: 'SCHEDULED', new_value: 'CANCELLED', reason: 'Panel unavailable' });
    const detail = await request(app).get(`/api/dashboard/interviews/${id}`).set(await asTa());
    expect(detail.body.cancelReason).toBe('Panel unavailable');
  });

  it('requires a reason', async () => {
    const id = await scheduledId('Isha');
    const ta = await asTa();
    for (const body of [{}, { reason: '' }, { reason: '   ' }, { reason: 'ab' }]) {
      const res = await request(app).post(`/api/interviews/${id}/cancel`).set(ta).send(body);
      expect(res.status).toBe(400);
      expect(res.body.details[0].field).toBe('reason');
    }
    expect((db.prepare('SELECT status FROM interviews WHERE id = ?').get(id) as any).status).toBe('SCHEDULED');
  });

  it('only Scheduled interviews can be cancelled', async () => {
    const completed = await scheduledId('Aarav');
    const res = await request(app).post(`/api/interviews/${completed}/cancel`).set(await asTa()).send({ reason: 'Not allowed' });
    expect(res.status).toBe(409);
    expect((await request(app).post('/api/interviews/9999/cancel').set(await asTa()).send({ reason: 'Whatever' })).status).toBe(404);
  });

  it('Reception and Interviewer cannot cancel', async () => {
    const id = await scheduledId('Isha');
    for (const who of [await asReception(), await asInterviewer()]) {
      expect((await request(app).post(`/api/interviews/${id}/cancel`).set(who).send({ reason: 'Trying anyway' })).status).toBe(403);
    }
    expect((await request(app).post(`/api/interviews/${id}/cancel`).send({ reason: 'No token' })).status).toBe(401);
    expect((db.prepare('SELECT status FROM interviews WHERE id = ?').get(id) as any).status).toBe('SCHEDULED');
  });
});

describe('lookups for filters', () => {
  it('lists active interviewers for staff only', async () => {
    const res = await request(app).get('/api/lookups/interviewers').set(await asTa());
    expect(res.body.map((i: any) => i.name)).toEqual(['Anita Rao', 'Meera Nair', 'Sanjay Kulkarni', 'Vikram Singh']);
    expect((await request(app).get('/api/lookups/interviewers').set(await asInterviewer())).status).toBe(403);
  });
});
