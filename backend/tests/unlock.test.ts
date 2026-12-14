import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;
const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password });
const admin = async () => ({ Authorization: `Bearer ${(await login('admin@ta-ims.local', 'Admin#Test1')).body.accessToken}` });
const ta = async () => ({ Authorization: `Bearer ${(await login('ta@ta-ims.local', PW)).body.accessToken}` });
const taId = () => (db.prepare("SELECT id FROM users WHERE email = 'reception@ta-ims.local'").get() as any).id as number;
const lockReception = async () => { for (let i = 0; i < 5; i++) await login('reception@ta-ims.local', 'wrong-password-1'); };
const userRow = async (id: number) => (await request(app).get(`/api/users/${id}`).set(await admin())).body;

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});

describe('Admin unlock after repeated failed sign-ins', () => {
  it('a locked account shows as locked, and Admin can unlock it so the user signs in at once', async () => {
    await lockReception();
    expect((await login('reception@ta-ims.local', PW)).status).toBe(429); // even the right password is refused while locked
    expect((await userRow(taId())).locked).toBe(true);
    const list = (await request(app).get('/api/users?size=50').set(await admin())).body.content;
    expect(list.find((u: any) => u.email === 'reception@ta-ims.local').locked).toBe(true);
    expect(list.find((u: any) => u.email === 'ta@ta-ims.local').locked).toBe(false);

    const res = await request(app).post(`/api/users/${taId()}/unlock`).set(await admin());
    expect(res.status).toBe(200);
    expect(res.body.locked).toBe(false);
    expect((await login('reception@ta-ims.local', PW)).status).toBe(200);
    expect(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'ACCOUNT_UNLOCKED' AND entity_id = ?").get(String(taId()))).toEqual({ n: 1 });
  });

  it('after an unlock the failure count starts again from zero', async () => {
    await lockReception();
    await request(app).post(`/api/users/${taId()}/unlock`).set(await admin());
    for (let i = 0; i < 4; i++) await login('reception@ta-ims.local', 'wrong-password-1');
    expect((await login('reception@ta-ims.local', PW)).status).toBe(200); // 4 failures are still under the limit of 5
  });

  it('only Admin can unlock; others are refused and the account stays locked', async () => {
    await lockReception();
    expect((await request(app).post(`/api/users/${taId()}/unlock`).set(await ta())).status).toBe(403);
    expect((await request(app).post(`/api/users/${taId()}/unlock`)).status).toBe(401);
    expect((await userRow(taId())).locked).toBe(true);
  });

  it('unlocking an account that is not locked is harmless and is not audited; an unknown user is 404', async () => {
    const res = await request(app).post(`/api/users/${taId()}/unlock`).set(await admin());
    expect(res.status).toBe(200);
    expect(res.body.locked).toBe(false);
    expect(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'ACCOUNT_UNLOCKED'").get()).toEqual({ n: 0 });
    expect((await request(app).post('/api/users/99999/unlock').set(await admin())).status).toBe(404);
  });

  it('unlocking one user leaves another user’s lock alone', async () => {
    for (let i = 0; i < 5; i++) await login('ta@ta-ims.local', 'wrong-password-1');
    await lockReception();
    await request(app).post(`/api/users/${taId()}/unlock`).set(await admin());
    expect((await login('ta@ta-ims.local', PW)).status).toBe(429);
  });
});
