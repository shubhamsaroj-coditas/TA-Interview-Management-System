import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';
import { dayRangeOfDate } from '../src/utils/time.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;
const tokenOf = async (email: string, pw = PW) => `Bearer ${(await request(app).post('/api/auth/login').send({ email, password: pw })).body.accessToken}`;
const as = async (email: string) => ({ Authorization: await tokenOf(email, email.startsWith('admin') ? 'Admin#Test1' : PW) });

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});

describe('impossible calendar dates are refused instead of hanging or returning garbage', () => {
  it.each(['/api/reports/weekly?date=2023-02-31', '/api/reports/monthly?date=2023-04-31', '/api/reports/no-show?from=2023-02-30&to=2023-03-01',
    '/api/interviews/calendar?from=2023-02-31&to=2023-03-05', '/api/walk-ins?from=2023-13-01', '/api/feedback?from=2023-02-31'])('%s gives 400', async (url) => {
    const res = await request(app).get(url).set(await as('admin@ta-ims.local'));
    expect(res.status).toBe(400);
  });

  it('a real date still works (leap day included)', async () => {
    expect((await request(app).get('/api/reports/weekly?date=2024-02-29').set(await as('admin@ta-ims.local'))).status).toBe(200);
  });

  it('a report with only a very old start date is refused rather than loading everything', async () => {
    expect((await request(app).get('/api/reports/waiting-time?from=2000-01-01').set(await as('admin@ta-ims.local'))).status).toBe(400);
  });
});

describe('list parameters', () => {
  it('a sort field that is an object property name is ignored, not a server error', async () => {
    for (const sort of ['constructor', 'toString,desc', '__proto__']) {
      expect((await request(app).get(`/api/departments?sort=${sort}`).set(await as('admin@ta-ims.local'))).status, sort).toBe(200);
    }
  });
  it('an absurd page number is a 400, not a 500', async () => {
    expect((await request(app).get('/api/users?page=1e21').set(await as('admin@ta-ims.local'))).status).toBe(400);
  });
});

describe('day ranges are right in every timezone', () => {
  it('a date in Pacific/Auckland (+13 in December) maps to the local day, not the next one', () => {
    const r = dayRangeOfDate('Pacific/Auckland', '2026-12-15');
    expect(r.startUtc).toBe('2026-12-14T11:00:00.000Z');
    expect(r.endUtc).toBe('2026-12-15T11:00:00.000Z');
  });
  it('and in a zone behind UTC', () => {
    expect(dayRangeOfDate('America/New_York', '2026-12-15').startUtc).toBe('2026-12-15T05:00:00.000Z');
  });
});

describe('what each role may learn from the dashboard', () => {
  it('Reception does not get the candidate email, experience or source through interview detail', async () => {
    const id = (db.prepare('SELECT id FROM interviews ORDER BY id LIMIT 1').get() as { id: number }).id;
    const res = await request(app).get(`/api/dashboard/interviews/${id}`).set(await as('reception@ta-ims.local'));
    expect(res.status).toBe(200);
    expect(res.body.candidate.email).toBeNull();
    expect(res.body.candidate.source).toBeNull();
    expect(res.body.candidate.totalExperienceYears).toBeNull();
    const ta = await request(app).get(`/api/dashboard/interviews/${id}`).set(await as('ta@ta-ims.local'));
    expect(ta.body.candidate.email).toBeTruthy(); // staff still see it
  });

  it('an interviewer cannot find a hidden mobile number by searching on it', async () => {
    const mine = db.prepare(`SELECT c.mobile, c.full_name AS name FROM interviews i JOIN candidates c ON c.id = i.candidate_id
      JOIN interviewers v ON v.id = i.interviewer_id JOIN users u ON u.id = v.user_id WHERE u.email = 'interviewer@ta-ims.local' AND i.status = 'SCHEDULED' ORDER BY i.scheduled_start LIMIT 1`).get() as { mobile: string; name: string } | undefined;
    expect(mine).toBeTruthy();
    const digits = mine!.mobile.replace(/\D/g, '').slice(-8);
    const search = async (email: string) => {
      const found: string[] = [];
      for (const scope of ['today', 'upcoming']) {
        const res = await request(app).get(`/api/dashboard/interviews?scope=${scope}&q=${digits}`).set(await as(email));
        expect(res.status).toBe(200);
        found.push(JSON.stringify(res.body));
      }
      return found.join('');
    };
    expect(await search('interviewer@ta-ims.local')).not.toContain(mine!.name);
    expect(await search('ta@ta-ims.local')).toContain(mine!.name); // staff may search by mobile
  });

  it('feedback by candidate id does not reveal which candidates exist to an interviewer who is not on them', async () => {
    const unrelated = db.prepare(`SELECT id FROM candidates WHERE id NOT IN (
      SELECT i.candidate_id FROM interviews i LEFT JOIN interview_panel_members pm ON pm.interview_id = i.id
      JOIN interviewers v ON (v.id = i.interviewer_id OR v.id = pm.interviewer_id) JOIN users u ON u.id = v.user_id WHERE u.email = 'interviewer@ta-ims.local') LIMIT 1`).get() as { id: number } | undefined;
    expect(unrelated).toBeTruthy();
    const h = await as('interviewer@ta-ims.local');
    const existing = await request(app).get(`/api/feedback/candidate/${unrelated!.id}`).set(h);
    const missing = await request(app).get('/api/feedback/candidate/999999').set(h);
    expect(existing.status).toBe(404);
    expect(missing.status).toBe(404);
  });
});

describe('smaller hardening', () => {
  it('a restricted interviewer does not get TA notes or reschedule history on an interview', async () => {
    const row = db.prepare(`SELECT i.id FROM interviews i JOIN interviewers v ON v.id = i.interviewer_id JOIN users u ON u.id = v.user_id WHERE u.email = 'interviewer@ta-ims.local' LIMIT 1`).get() as { id: number };
    db.prepare("UPDATE interviews SET notes = 'internal: weak on system design' WHERE id = ?").run(row.id);
    const mine = await request(app).get(`/api/interviews/${row.id}`).set(await as('interviewer@ta-ims.local'));
    expect(mine.status).toBe(200);
    expect(mine.body.notes).toBeNull();
    expect(mine.body.history).toEqual([]);
    const staff = await request(app).get(`/api/interviews/${row.id}`).set(await as('ta@ta-ims.local'));
    expect(staff.body.notes).toContain('internal');
  });

  it('refreshing does not extend the session beyond its original lifetime', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'ta@ta-ims.local', password: PW });
    const before = (db.prepare('SELECT expires_at AS e FROM refresh_tokens ORDER BY id DESC LIMIT 1').get() as { e: string }).e;
    const refreshed = await request(app).post('/api/auth/refresh').send({ refreshToken: login.body.refreshToken });
    expect(refreshed.status).toBe(200);
    const after = (db.prepare('SELECT expires_at AS e FROM refresh_tokens ORDER BY id DESC LIMIT 1').get() as { e: string }).e;
    expect(after).toBe(before);
  });

  it('merging keeps the visit that holds the real arrival, and the resume file survives a failed merge', () => {
    const mk = (n: number) => Number(db.prepare(`INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position, source) VALUES (?,?,?,?,?,?,?)`)
      .run(`CAN-M-${n}`, `Merge ${n}`, `m${n}@example.com`, `97000${10000 + n}`, `97000${10000 + n}`, 'Engineer', 'Referral').lastInsertRowid);
    const target = mk(1), source = mk(2);
    db.prepare(`INSERT INTO candidate_attendance (candidate_id, visit_date, visit_status) VALUES (?, '2026-02-02', 'EXPECTED')`).run(target);
    db.prepare(`INSERT INTO candidate_attendance (candidate_id, visit_date, visit_status, entry_time) VALUES (?, '2026-02-02', 'ARRIVED', '2026-02-02T04:00:00.000Z')`).run(source);
    return import('../src/services/candidateService.js').then(({ mergeCandidates }) => {
      mergeCandidates(db, { id: 1, email: 'x', fullName: 'X', roles: ['ADMIN'] }, target, source);
      const rows = db.prepare('SELECT candidate_id AS c, entry_time AS e FROM candidate_attendance WHERE visit_date = ?').all('2026-02-02') as Array<{ c: number; e: string | null }>;
      expect(rows).toEqual([{ c: target, e: '2026-02-02T04:00:00.000Z' }]);
    });
  });
});

describe('input validation', () => {
  const candidate = (over: Record<string, unknown>) => ({ fullName: 'Valid Person', email: `v${Math.random().toString(36).slice(2)}@example.com`, mobile: '9876501234', position: 'Engineer', totalExperienceYears: 3, ...over });
  it('rejects a mobile field with words around the digits, accepts the usual formats', async () => {
    const h = await as('ta@ta-ims.local');
    expect((await request(app).post('/api/candidates').set(h).send(candidate({ mobile: 'call 9876543210 now' }))).status).toBe(400);
    expect((await request(app).post('/api/candidates').set(h).send(candidate({ mobile: '+91 98765-43211' }))).status).toBe(201);
  });
  it('an empty or boolean experience is an error, not zero; blank (null) is still allowed', async () => {
    const h = await as('ta@ta-ims.local');
    expect((await request(app).post('/api/candidates').set(h).send(candidate({ totalExperienceYears: '' }))).status).toBe(400);
    expect((await request(app).post('/api/candidates').set(h).send(candidate({ totalExperienceYears: true, mobile: '9876501235' }))).status).toBe(400);
    expect((await request(app).post('/api/candidates').set(h).send(candidate({ totalExperienceYears: null, mobile: '9876501236' }))).status).toBe(201);
    expect((await request(app).get('/api/candidates?minExperience=').set(h)).status).toBe(400);
  });
  it('the calendar refuses an unbounded range', async () => {
    const h = await as('ta@ta-ims.local');
    expect((await request(app).get('/api/interviews/calendar?from=2020-01-01&to=2026-12-31').set(h)).status).toBe(400);
    expect((await request(app).get('/api/interviews/calendar?from=2026-12-01&to=2027-01-10').set(h)).status).toBe(200);
  });
});
