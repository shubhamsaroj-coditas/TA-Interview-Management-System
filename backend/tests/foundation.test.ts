import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import type { Db } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';
import { hashPassword } from '../src/security/passwords.js';
import { authenticate, requireRole } from '../src/security/auth.js';
import { createSession } from '../src/security/sessions.js';
import type { RoleName } from '../src/db/seed.js';
import { validate } from '../src/validation/validate.js';
import { notFound } from '../src/errors/AppError.js';
import { recordAudit } from '../src/utils/audit.js';
import { formatInZone, minutesBetween, isValidTimezone, dateInZone } from '../src/utils/time.js';
import { normalizeMobile } from '../src/validation/common.js';

let db: Db;
let app: Express;

function createUser(role: RoleName, opts: { active?: boolean; email?: string } = {}): number {
  const email = opts.email ?? `${role.toLowerCase()}-${Math.random().toString(36).slice(2)}@test.local`;
  const info = db
    .prepare('INSERT INTO users (full_name, email, password_hash, active) VALUES (?, ?, ?, ?)')
    .run(`${role} user`, email, hashPassword('Password#1'), opts.active === false ? 0 : 1);
  const roleId = (db.prepare('SELECT id FROM roles WHERE name = ?').get(role) as { id: number }).id;
  db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(info.lastInsertRowid, roleId);
  return Number(info.lastInsertRowid);
}

const bearer = (userId: number) => ({ Authorization: `Bearer ${createSession(db, userId).accessToken}` });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1' }));
  app = createApp({
    db,
    configure: (a) => {
      a.get('/api/_test/admin-only', authenticate(db), requireRole('ADMIN'), (_req, res) => res.json({ ok: true }));
      a.post(
        '/api/_test/echo',
        validate({ body: z.object({ name: z.string().min(1, 'Name is required'), age: z.number().int().min(18) }) }),
        (req, res) => res.json(req.body),
      );
      a.get('/api/_test/missing', () => {
        throw notFound('Candidate not found');
      });
      a.get('/api/_test/boom', () => {
        throw new Error('SELECT secret FROM users -- stack details');
      });
    },
  });
});

describe('FND-01/02: in-memory database and seed data', () => {
  it('seeds roles, departments, default settings and the first admin on start', () => {
    const roles = db.prepare('SELECT name FROM roles ORDER BY name').all().map((r: any) => r.name);
    expect(roles).toEqual(['ADMIN', 'INTERVIEWER', 'RECEPTION', 'TA']);
    expect((db.prepare('SELECT COUNT(*) n FROM departments').get() as any).n).toBeGreaterThan(0);
    const settings = Object.fromEntries(
      db.prepare('SELECT setting_key k, value v FROM app_settings').all().map((r: any) => [r.k, r.v]),
    );
    expect(settings).toMatchObject({ timezone: 'Asia/Kolkata', waiting_threshold_minutes: '15', no_show_grace_minutes: '30' });
    const admin = db
      .prepare("SELECT u.password_hash h FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE r.name='ADMIN'")
      .get() as any;
    expect(admin.h).not.toBe('Admin#Test1'); // stored hashed
    expect(admin.h).toMatch(/^\$2[aby]\$/);
  });

  it('a new start gives a fresh database: created data is gone, seed data is back', () => {
    db.prepare("INSERT INTO departments (name) VALUES ('Temp Dept')").run();
    const second = bootstrapDatabase({ adminPassword: 'Admin#Test1' });
    expect(second.db.prepare("SELECT 1 FROM departments WHERE name='Temp Dept'").get()).toBeUndefined();
    expect((second.db.prepare('SELECT COUNT(*) n FROM roles').get() as any).n).toBe(4);
  });

  it('generates a random admin password when none is configured', () => {
    const { seed } = bootstrapDatabase();
    expect(seed.generatedAdminPassword).toBeTruthy();
    expect(seed.generatedAdminPassword!.length).toBeGreaterThanOrEqual(12);
  });

  it('migrations are idempotent', () => {
    expect(runMigrations(db)).toEqual([]);
  });
});

describe('FND-03/04/05: timestamps', () => {
  it('sets created_at once and refreshes updated_at on update', async () => {
    const id = Number(db.prepare("INSERT INTO departments (name) VALUES ('Legal')").run().lastInsertRowid);
    const before = db.prepare('SELECT created_at c, updated_at u FROM departments WHERE id=?').get(id) as any;
    expect(before.c).toBeTruthy();
    await sleep(25);
    db.prepare("UPDATE departments SET active = 0 WHERE id=?").run(id);
    const after = db.prepare('SELECT created_at c, updated_at u FROM departments WHERE id=?').get(id) as any;
    expect(after.c).toBe(before.c);
    expect(after.u > before.u).toBe(true);
  });

  it('stores timestamps as UTC ISO strings', () => {
    const row = db.prepare('SELECT created_at c FROM roles LIMIT 1').get() as any;
    expect(row.c).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('displays UTC instants in the configured timezone', async () => {
    expect(formatInZone('2026-12-14T04:30:00.000Z', 'Asia/Kolkata')).toBe('2026-12-14 10:00:00');
    expect(formatInZone('2026-12-14T04:30:00.000Z', 'UTC')).toBe('2026-12-14 04:30:00');
    expect(formatInZone(null, 'UTC')).toBeNull();
    // "today" follows the local calendar day: 20:00 UTC is already the next day in IST
    expect(dateInZone('2026-12-14T20:00:00.000Z', 'Asia/Kolkata')).toBe('2026-12-15');
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);

    const res = await request(app).get('/api/departments').set(bearer(createUser('TA')));
    expect(res.body.content[0].createdAtLocal).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it('calculates whole minutes between instants (never negative)', () => {
    expect(minutesBetween('2026-12-14T04:25:00.000Z', '2026-12-14T04:50:00.000Z')).toBe(25);
    expect(minutesBetween('2026-12-14T04:50:00.000Z', '2026-12-14T04:25:00.000Z')).toBe(0);
    expect(minutesBetween(null, '2026-12-14T04:50:00.000Z')).toBeNull();
  });
});

describe('FND-06/10/11: validation and error handling', () => {
  it('returns structured field errors for invalid payloads', async () => {
    const res = await request(app).post('/api/_test/echo').send({ name: '', age: 10 });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', path: '/api/_test/echo' });
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'name', message: 'Name is required' }), expect.objectContaining({ field: 'age' })]),
    );
    expect(JSON.stringify(res.body)).not.toMatch(/stack| at /i);
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app).post('/api/_test/echo').set('Content-Type', 'application/json').send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BAD_REQUEST');
  });

  it('returns 404 with a clear message for missing records and unknown routes', async () => {
    const res = await request(app).get('/api/_test/missing');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', message: 'Candidate not found' });
    const unknown = await request(app).get('/api/nope');
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('NOT_FOUND');
  });

  it('never leaks internals on unexpected errors', async () => {
    const res = await request(app).get('/api/_test/boom');
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('An unexpected error occurred');
    expect(JSON.stringify(res.body)).not.toMatch(/SELECT|secret|stack/i);
  });

  it('never exposes password hashes or tokens in API responses', async () => {
    const res = await request(app).get('/api/departments').set(bearer(createUser('ADMIN')));
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash|token/i);
  });
});

describe('FND-07/08: authentication and server-side authorization', () => {
  it('rejects requests without a token', async () => {
    const res = await request(app).get('/api/departments');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('rejects malformed and expired tokens', async () => {
    const bad = await request(app).get('/api/departments').set('Authorization', 'Bearer not.a.token');
    expect(bad.status).toBe(401);
    const userId = createUser('TA');
    const expired = jwt.sign({}, env.jwtSecret, { subject: String(userId), expiresIn: -60 });
    const res = await request(app).get('/api/departments').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
  });

  it('rejects tokens signed with another secret', async () => {
    const userId = createUser('TA');
    const forged = jwt.sign({}, 'some-other-secret', { subject: String(userId) });
    const res = await request(app).get('/api/departments').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('refuses a deactivated user immediately, even with a valid token', async () => {
    const userId = createUser('TA');
    const ok = await request(app).get('/api/departments').set(bearer(userId));
    expect(ok.status).toBe(200);
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(userId);
    const res = await request(app).get('/api/departments').set(bearer(userId));
    expect(res.status).toBe(401);
  });

  it('enforces roles on the server: Reception is blocked from an Admin-only API', async () => {
    const res = await request(app).get('/api/_test/admin-only').set(bearer(createUser('RECEPTION')));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    const admin = await request(app).get('/api/_test/admin-only').set(bearer(createUser('ADMIN')));
    expect(admin.status).toBe(200);
  });

  it('applies role changes without waiting for the token to expire', async () => {
    const userId = createUser('ADMIN');
    db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(userId);
    const roleId = (db.prepare("SELECT id FROM roles WHERE name='TA'").get() as any).id;
    db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)').run(userId, roleId);
    const res = await request(app).get('/api/_test/admin-only').set(bearer(userId));
    expect(res.status).toBe(403);
  });
});

describe('FND-09: pagination and sorting', () => {
  it('returns the requested page, order and totals', async () => {
    for (let i = 1; i <= 30; i++) db.prepare('INSERT INTO departments (name) VALUES (?)').run(`Dept ${String(i).padStart(2, '0')}`);
    const total = (db.prepare('SELECT COUNT(*) n FROM departments').get() as any).n;
    const res = await request(app).get('/api/departments?page=2&size=10&sort=name,desc').set(bearer(createUser('TA')));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 2, size: 10, totalElements: total, totalPages: Math.ceil(total / 10) });
    expect(res.body.content).toHaveLength(10);
    const names: string[] = res.body.content.map((d: any) => d.name);
    expect([...names].sort((a, b) => b.localeCompare(a))).toEqual(names);
  });

  it('filters by search text', async () => {
    const res = await request(app).get('/api/departments?q=engine').set(bearer(createUser('TA')));
    expect(res.body.content.map((d: any) => d.name)).toEqual(['Engineering']);
  });

  it('validates paging parameters and ignores unsafe sort fields', async () => {
    const headers = bearer(createUser('TA'));
    expect((await request(app).get('/api/departments?size=1000').set(headers)).status).toBe(400);
    expect((await request(app).get('/api/departments?page=0').set(headers)).status).toBe(400);
    const injected = await request(app).get('/api/departments?sort=name;DROP TABLE users,asc').set(headers);
    expect(injected.status).toBe(200);
    expect(db.prepare('SELECT COUNT(*) n FROM users').get()).toBeDefined();
  });
});

describe('FND-12: audit log', () => {
  it('records who, what, old/new value and time', () => {
    const adminId = createUser('ADMIN');
    recordAudit(db, { entityType: 'AppSetting', entityId: 'timezone', action: 'UPDATE', field: 'value', oldValue: 'Asia/Kolkata', newValue: 'UTC', reason: 'test', performedBy: adminId });
    const row = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 1').get() as any;
    expect(row).toMatchObject({ entity_type: 'AppSetting', entity_id: 'timezone', action: 'UPDATE', field: 'value', old_value: 'Asia/Kolkata', new_value: 'UTC', reason: 'test', performed_by: adminId });
    expect(row.performed_at).toMatch(/Z$/);
  });
});

describe('FND-15: API documentation', () => {
  it('serves the OpenAPI document and the Swagger UI', async () => {
    const json = await request(app).get('/api/docs.json');
    expect(json.status).toBe(200);
    expect(Object.keys(json.body.paths)).toEqual(expect.arrayContaining(['/health', '/departments']));
    const ui = await request(app).get('/api/docs/');
    expect(ui.status).toBe(200);
    expect(ui.text).toContain('swagger-ui');
  });

  it('reports health with database status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.body).toMatchObject({ status: 'UP', database: { name: 'ta_ims', status: 'UP' }, timezone: 'Asia/Kolkata' });
  });
});

describe('schema integrity rules the modules rely on', () => {
  const insertCandidate = (email: string, mobile: string, code: string) =>
    db
      .prepare('INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position) VALUES (?,?,?,?,?,?)')
      .run(code, 'A Candidate', email, mobile, normalizeMobile(mobile), 'Developer');

  it('blocks duplicate candidate email (case-insensitive) and equivalent mobile formats', () => {
    insertCandidate('Jane@Example.com', '+91 98765 43210', 'CAN-2026-00001');
    expect(() => insertCandidate('jane@example.com', '9000000000', 'CAN-2026-00002')).toThrow(/UNIQUE/);
    expect(() => insertCandidate('other@example.com', '9876543210', 'CAN-2026-00003')).toThrow(/UNIQUE/);
  });

  it('enforces foreign keys', () => {
    expect(() =>
      db.prepare("INSERT INTO interviews (candidate_id, round_name) VALUES (9999, 'Round 1')").run(),
    ).toThrow(/FOREIGN KEY/);
  });

  it('enforces the 1-5 rating scale and one feedback per interviewer per interview', () => {
    insertCandidate('c@example.com', '9111111111', 'CAN-2026-00010');
    const cand = (db.prepare("SELECT id FROM candidates WHERE email='c@example.com'").get() as any).id;
    db.prepare("INSERT INTO interviewers (employee_id, name, email) VALUES ('E1','Int One','int1@test.local')").run();
    const interviewer = (db.prepare("SELECT id FROM interviewers WHERE employee_id='E1'").get() as any).id;
    const interview = Number(db.prepare("INSERT INTO interviews (candidate_id, round_name, interviewer_id) VALUES (?, 'Round 1', ?)").run(cand, interviewer).lastInsertRowid);
    const insert = (rating: number) =>
      db
        .prepare(
          "INSERT INTO interview_feedback (interview_id, interviewer_id, technical_rating, communication_rating, problem_solving_rating, overall_rating, recommendation) VALUES (?,?,?,?,?,?, 'SELECTED')",
        )
        .run(interview, interviewer, rating, 3, 3, 3);
    expect(() => insert(0)).toThrow(/CHECK/);
    expect(() => insert(6)).toThrow(/CHECK/);
    insert(5);
    expect(() => insert(4)).toThrow(/UNIQUE/);
  });

  it('allows one visit per candidate per day and rejects unknown statuses', () => {
    insertCandidate('v@example.com', '9222222222', 'CAN-2026-00020');
    const cand = (db.prepare("SELECT id FROM candidates WHERE email='v@example.com'").get() as any).id;
    db.prepare("INSERT INTO candidate_attendance (candidate_id, visit_date) VALUES (?, '2026-12-14')").run(cand);
    expect(() => db.prepare("INSERT INTO candidate_attendance (candidate_id, visit_date) VALUES (?, '2026-12-14')").run(cand)).toThrow(/UNIQUE/);
    expect(() => db.prepare("INSERT INTO candidate_attendance (candidate_id, visit_date, visit_status) VALUES (?, '2026-12-15', 'BOGUS')").run(cand)).toThrow(/CHECK/);
  });

  it('normalizes mobile numbers', () => {
    expect(normalizeMobile('+91 98765-43210')).toBe('9876543210');
    expect(normalizeMobile('098765 43210'.replace('0', ''))).toBe('9876543210');
  });
});
