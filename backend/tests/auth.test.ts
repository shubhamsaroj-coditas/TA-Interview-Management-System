import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import type { Db } from '../src/db/database.js';

const ADMIN_EMAIL = 'admin@ta-ims.local';
const ADMIN_PW = 'Admin#Test1';

let db: Db;
let app: Express;

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: ADMIN_PW, adminEmail: ADMIN_EMAIL }));
  app = createApp({ db });
});

const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password });
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function adminToken(): Promise<string> {
  return (await login(ADMIN_EMAIL, ADMIN_PW)).body.accessToken;
}

/** Creates a user through the real API (as the seeded admin) and returns their credentials. */
async function createUser(roles: string[], overrides: Record<string, unknown> = {}) {
  const token = await adminToken();
  const email = `${roles[0].toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@test.local`;
  const body = { fullName: 'Test Person', email, password: 'Secret#123', roles, ...overrides };
  const res = await request(app).post('/api/users').set(auth(token)).send(body);
  expect(res.status).toBe(201);
  return { id: res.body.id as number, email: body.email as string, password: body.password as string, adminToken: token };
}

describe('AUTH-01/19: sign in', () => {
  it('signs in the seeded admin and returns tokens and the user (AUTH-19, AUTH-01)', async () => {
    const res = await login(ADMIN_EMAIL, ADMIN_PW);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tokenType: 'Bearer', user: { email: ADMIN_EMAIL, roles: ['ADMIN'] } });
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash/i);
    const me = await request(app).get('/api/auth/me').set(auth(res.body.accessToken));
    expect(me.body.email).toBe(ADMIN_EMAIL);
    const row = db.prepare('SELECT last_login_at l FROM users WHERE email = ?').get(ADMIN_EMAIL) as any;
    expect(row.l).toMatch(/Z$/);
  });

  it('matches the email case-insensitively', async () => {
    expect((await login('ADMIN@TA-IMS.LOCAL', ADMIN_PW)).status).toBe(200);
  });

  it('AUTH-02/03: wrong password and unknown email give the same generic error', async () => {
    const wrong = await login(ADMIN_EMAIL, 'wrong-password');
    const unknown = await login('nobody@test.local', 'whatever1');
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.message).toBe('Invalid email or password');
    expect(unknown.body.message).toBe(wrong.body.message);
    expect(wrong.body.code).toBe(unknown.body.code);
  });

  it('AUTH-08: validates the login payload', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: any) => d.field).sort()).toEqual(['email', 'password']);
  });

  it('AUTH-07: stores passwords hashed, never in plain text', async () => {
    const u = await createUser(['TA']);
    const row = db.prepare('SELECT password_hash h FROM users WHERE id = ?').get(u.id) as any;
    expect(row.h).not.toContain(u.password);
    expect(row.h).toMatch(/^\$2[aby]\$/);
  });
});

describe('AUTH-09: brute-force protection', () => {
  it('locks sign-in after repeated failures, even for the right password, and only for that account', async () => {
    const other = await createUser(['TA']);
    for (let i = 0; i < env.loginMaxAttempts; i++) {
      expect((await login(ADMIN_EMAIL, 'bad-password-' + i)).status).toBe(401);
    }
    const locked = await login(ADMIN_EMAIL, ADMIN_PW);
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe('TOO_MANY_ATTEMPTS');
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    expect((await login(other.email, other.password)).status).toBe(200); // other accounts unaffected
  });

  it('a successful sign-in resets the failure counter', async () => {
    for (let i = 0; i < env.loginMaxAttempts - 1; i++) await login(ADMIN_EMAIL, 'bad' + i);
    expect((await login(ADMIN_EMAIL, ADMIN_PW)).status).toBe(200);
    for (let i = 0; i < env.loginMaxAttempts - 1; i++) await login(ADMIN_EMAIL, 'bad' + i);
    expect((await login(ADMIN_EMAIL, ADMIN_PW)).status).toBe(200);
  });
});

describe('AUTH-05/06: logout, expiry and refresh', () => {
  it('logout ends the session: the old access token and refresh token stop working', async () => {
    const s = (await login(ADMIN_EMAIL, ADMIN_PW)).body;
    expect((await request(app).post('/api/auth/logout').set(auth(s.accessToken))).status).toBe(204);
    expect((await request(app).get('/api/auth/me').set(auth(s.accessToken))).status).toBe(401);
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);
  });

  it('rejects expired tokens', async () => {
    const s = (await login(ADMIN_EMAIL, ADMIN_PW)).body;
    const decoded = jwt.decode(s.accessToken) as { sub: string; sid: number };
    const expired = jwt.sign({ sid: decoded.sid }, env.jwtSecret, { subject: decoded.sub, expiresIn: -10 });
    expect((await request(app).get('/api/auth/me').set(auth(expired))).status).toBe(401);
  });

  it('rejects a token without a session', async () => {
    const decoded = jwt.decode((await login(ADMIN_EMAIL, ADMIN_PW)).body.accessToken) as { sub: string };
    const noSession = jwt.sign({}, env.jwtSecret, { subject: decoded.sub });
    expect((await request(app).get('/api/auth/me').set(auth(noSession))).status).toBe(401);
  });

  it('refresh rotates tokens: the old refresh token works once only', async () => {
    const s = (await login(ADMIN_EMAIL, ADMIN_PW)).body;
    const next = await request(app).post('/api/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(next.status).toBe(200);
    expect(next.body.refreshToken).not.toBe(s.refreshToken);
    expect((await request(app).get('/api/auth/me').set(auth(next.body.accessToken))).status).toBe(200);
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set(auth(s.accessToken))).status).toBe(401); // old session revoked
  });

  it('stores only a hash of the refresh token', async () => {
    const s = (await login(ADMIN_EMAIL, ADMIN_PW)).body;
    const rows = db.prepare('SELECT token_hash h FROM refresh_tokens').all() as any[];
    expect(rows.some((r) => r.h === s.refreshToken)).toBe(false);
  });
});

describe('AUTH-10/11: create users', () => {
  it('creates a TA user who can sign in and has TA access only', async () => {
    const u = await createUser(['TA']);
    const res = await login(u.email, u.password);
    expect(res.status).toBe(200);
    expect(res.body.user.roles).toEqual(['TA']);
    const token = res.body.accessToken;
    expect((await request(app).get('/api/departments').set(auth(token))).status).toBe(200);
    expect((await request(app).get('/api/users').set(auth(token))).status).toBe(403);
  });

  it('supports several roles on one user', async () => {
    const u = await createUser(['TA', 'INTERVIEWER']);
    const me = await request(app).get('/api/auth/me').set(auth((await login(u.email, u.password)).body.accessToken));
    expect(me.body.roles).toEqual(['TA', 'INTERVIEWER']);
  });

  it('blocks a duplicate email (case-insensitive) with a clear message', async () => {
    const u = await createUser(['TA']);
    const res = await request(app)
      .post('/api/users')
      .set(auth(u.adminToken))
      .send({ fullName: 'Another', email: u.email.toUpperCase(), password: 'Secret#123', roles: ['TA'] });
    expect(res.status).toBe(409);
    expect(res.body.details[0]).toMatchObject({ field: 'email' });
  });

  it('validates fields and password strength', async () => {
    const token = await adminToken();
    const res = await request(app).post('/api/users').set(auth(token)).send({ fullName: 'A', email: 'not-an-email', password: 'short', roles: [] });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: any) => d.field)).toEqual(expect.arrayContaining(['fullName', 'email', 'password', 'roles']));
    const weak = await request(app).post('/api/users').set(auth(token)).send({ fullName: 'Valid Name', email: 'v@test.local', password: 'allletters', roles: ['TA'] });
    expect(weak.body.details[0].message).toMatch(/number/);
    const badRole = await request(app).post('/api/users').set(auth(token)).send({ fullName: 'Valid Name', email: 'v@test.local', password: 'Secret#123', roles: ['SUPERUSER'] });
    expect(badRole.status).toBe(400);
  });
});

describe('AUTH-12: edit user and roles', () => {
  it('changes name, email and roles; the new role applies immediately; changes are audited', async () => {
    const u = await createUser(['RECEPTION']);
    const session = (await login(u.email, u.password)).body.accessToken;
    expect((await request(app).get('/api/departments').set(auth(session))).status).toBe(200);

    const res = await request(app)
      .put(`/api/users/${u.id}`)
      .set(auth(u.adminToken))
      .send({ fullName: 'Renamed Person', email: 'renamed@test.local', roles: ['ADMIN'] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ fullName: 'Renamed Person', email: 'renamed@test.local', roles: ['ADMIN'] });
    expect((await request(app).get('/api/users').set(auth(session))).status).toBe(200); // now admin, same token

    const audit = db.prepare("SELECT action, field FROM audit_logs WHERE entity_type='User' AND entity_id=? ORDER BY id").all(String(u.id)) as any[];
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['CREATE', 'UPDATE', 'ROLES_CHANGED']));
  });

  it('rejects an email that belongs to another user', async () => {
    const a = await createUser(['TA']);
    const b = await createUser(['TA']);
    const res = await request(app).put(`/api/users/${b.id}`).set(auth(a.adminToken)).send({ fullName: 'Name Here', email: a.email, roles: ['TA'] });
    expect(res.status).toBe(409);
  });

  it('never leaves the system without an active administrator', async () => {
    const token = await adminToken();
    const adminId = (db.prepare('SELECT id FROM users WHERE email = ?').get(ADMIN_EMAIL) as any).id;
    const demote = await request(app).put(`/api/users/${adminId}`).set(auth(token)).send({ fullName: 'System Administrator', email: ADMIN_EMAIL, roles: ['TA'] });
    expect(demote.status).toBe(409);
    expect(demote.body.message).toMatch(/administrator/i);
  });

  it('returns 404 for an unknown user', async () => {
    const res = await request(app).get('/api/users/9999').set(auth(await adminToken()));
    expect(res.status).toBe(404);
  });
});

describe('AUTH-13: deactivate', () => {
  it('refuses sign-in and existing tokens immediately; reactivation restores access', async () => {
    const u = await createUser(['TA']);
    const s = (await login(u.email, u.password)).body;
    const off = await request(app).patch(`/api/users/${u.id}/status`).set(auth(u.adminToken)).send({ active: false });
    expect(off.body.active).toBe(false);

    expect((await request(app).get('/api/auth/me').set(auth(s.accessToken))).status).toBe(401);
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);
    const refused = await login(u.email, u.password);
    expect(refused.status).toBe(403);
    expect(refused.body.message).toMatch(/deactivated/i);

    await request(app).patch(`/api/users/${u.id}/status`).set(auth(u.adminToken)).send({ active: true });
    expect((await login(u.email, u.password)).status).toBe(200);
  });

  it('does not let an admin deactivate themselves or the last administrator', async () => {
    const token = await adminToken();
    const adminId = (db.prepare('SELECT id FROM users WHERE email = ?').get(ADMIN_EMAIL) as any).id;
    const res = await request(app).patch(`/api/users/${adminId}/status`).set(auth(token)).send({ active: false });
    expect(res.status).toBe(409);
  });
});

describe('AUTH-14: reset password', () => {
  it('the new password works, the old one does not, and old sessions end', async () => {
    const u = await createUser(['TA']);
    const s = (await login(u.email, u.password)).body;
    const res = await request(app).post(`/api/users/${u.id}/reset-password`).set(auth(u.adminToken)).send({ newPassword: 'Brand#New99' });
    expect(res.status).toBe(204);
    expect((await login(u.email, u.password)).status).toBe(401);
    expect((await login(u.email, 'Brand#New99')).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(auth(s.accessToken))).status).toBe(401);
    const audit = db.prepare("SELECT new_value FROM audit_logs WHERE action='PASSWORD_RESET'").get() as any;
    expect(audit.new_value).toBeNull(); // the password itself is never logged
  });

  it('rejects a weak new password', async () => {
    const u = await createUser(['TA']);
    const res = await request(app).post(`/api/users/${u.id}/reset-password`).set(auth(u.adminToken)).send({ newPassword: '1234' });
    expect(res.status).toBe(400);
  });

  it('lets a user change their own password with the current one', async () => {
    const u = await createUser(['TA']);
    const s = (await login(u.email, u.password)).body;
    const bad = await request(app).post('/api/auth/change-password').set(auth(s.accessToken)).send({ currentPassword: 'nope', newPassword: 'Another#Pw1' });
    expect(bad.status).toBe(400);
    const ok = await request(app).post('/api/auth/change-password').set(auth(s.accessToken)).send({ currentPassword: u.password, newPassword: 'Another#Pw1' });
    expect(ok.status).toBe(204);
    expect((await login(u.email, 'Another#Pw1')).status).toBe(200);
  });
});

describe('AUTH-15: only Admin manages users', () => {
  it.each(['TA', 'RECEPTION', 'INTERVIEWER'])('%s gets 403 on every user API', async (role) => {
    const u = await createUser([role]);
    const t = auth((await login(u.email, u.password)).body.accessToken);
    expect((await request(app).get('/api/users').set(t)).status).toBe(403);
    expect((await request(app).get(`/api/users/${u.id}`).set(t)).status).toBe(403);
    expect((await request(app).post('/api/users').set(t).send({})).status).toBe(403);
    expect((await request(app).put(`/api/users/${u.id}`).set(t).send({})).status).toBe(403);
    expect((await request(app).patch(`/api/users/${u.id}/status`).set(t).send({ active: false })).status).toBe(403);
    expect((await request(app).post(`/api/users/${u.id}/reset-password`).set(t).send({})).status).toBe(403);
    expect((await request(app).get('/api/roles').set(t)).status).toBe(403);
  });

  it('requires authentication', async () => {
    expect((await request(app).get('/api/users')).status).toBe(401);
  });
});

describe('user list', () => {
  it('paginates, sorts, searches and filters without exposing secrets', async () => {
    const token = await adminToken();
    for (let i = 1; i <= 12; i++) await createUser(i % 2 ? ['TA'] : ['RECEPTION'], { fullName: `Person ${String(i).padStart(2, '0')}`, email: `p${i}@list.test` });
    const page = await request(app).get('/api/users?page=2&size=5&sort=fullName,asc').set(auth(token));
    expect(page.body).toMatchObject({ page: 2, size: 5, totalElements: 13, totalPages: 3 });
    expect(page.body.content).toHaveLength(5);
    expect(JSON.stringify(page.body)).not.toMatch(/password|hash/i);

    const search = await request(app).get('/api/users?q=person 07').set(auth(token));
    expect(search.body.content.map((u: any) => u.fullName)).toEqual(['Person 07']);
    const byRole = await request(app).get('/api/users?role=RECEPTION&size=50').set(auth(token));
    expect(byRole.body.totalElements).toBe(6);
    expect(byRole.body.content.every((u: any) => u.roles.includes('RECEPTION'))).toBe(true);
    const inactive = await request(app).get('/api/users?active=false').set(auth(token));
    expect(inactive.body.totalElements).toBe(0);
  });

  it('lists roles for forms', async () => {
    const res = await request(app).get('/api/roles').set(auth(await adminToken()));
    expect(res.body.map((r: any) => r.name)).toEqual(['ADMIN', 'TA', 'RECEPTION', 'INTERVIEWER']);
  });
});
