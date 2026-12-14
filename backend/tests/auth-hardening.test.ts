import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';
import { LoginThrottle } from '../src/security/loginThrottle.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;
const login = (email: string, password = PW) => request(app).post('/api/auth/login').send({ email, password });

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});

describe('refresh token reuse detection', () => {
  it('replaying an already used token after the grace period ends every session of that user', async () => {
    const first = (await login('ta@ta-ims.local')).body;
    const second = (await request(app).post('/api/auth/refresh').send({ refreshToken: first.refreshToken })).body;
    expect(second.accessToken).toBeTruthy();
    // pretend the rotation happened a minute ago
    db.prepare("UPDATE refresh_tokens SET rotated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 minute') WHERE rotated_at IS NOT NULL").run();
    const replay = await request(app).post('/api/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(replay.status).toBe(401);
    // the newer token (the other holder's) no longer works either, and the access token is dead
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: second.refreshToken })).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${second.accessToken}`)).status).toBe(401);
  });

  it('a quick retry with the old token (a lost response) does not sign the user out', async () => {
    const first = (await login('ta@ta-ims.local')).body;
    const second = (await request(app).post('/api/auth/refresh').send({ refreshToken: first.refreshToken })).body;
    const retry = await request(app).post('/api/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(retry.status).toBe(401); // the old token itself is still refused
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: second.refreshToken })).status).toBe(200); // but the new one survives
  });

  it('a token ended by logout is not treated as theft', async () => {
    const a = (await login('ta@ta-ims.local')).body;
    const b = (await login('ta@ta-ims.local')).body;
    await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${a.accessToken}`);
    await request(app).post('/api/auth/refresh').send({ refreshToken: a.refreshToken });
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${b.accessToken}`)).status).toBe(200);
  });
});

describe('login throttle', () => {
  it('guessing from many addresses still locks the email for everyone', () => {
    let t = 0;
    const throttle = new LoginThrottle(5, 60_000, () => t);
    for (let i = 0; i < 20; i++) throttle.recordFailure(`victim@example.com|10.0.0.${i}`); // 1 attempt per address
    expect(throttle.retryAfterSeconds('victim@example.com|10.9.9.9')).toBeGreaterThan(0);
    expect(throttle.retryAfterSeconds('other@example.com|10.9.9.9')).toBe(0);
    t += 61_000;
    expect(throttle.retryAfterSeconds('victim@example.com|10.9.9.9')).toBe(0);
  });

  it('forgets idle entries so random emails cannot grow memory without limit', () => {
    let t = 0;
    const throttle = new LoginThrottle(5, 60_000, () => t);
    for (let i = 0; i < 6000; i++) throttle.recordFailure(`u${i}@example.com|1.1.1.1`);
    t += 120_000;
    throttle.recordFailure('trigger@example.com|1.1.1.1');
    expect(((throttle as any).entries as Map<string, unknown>).size).toBeLessThan(10);
  });

  it('wrong attempts against a deactivated account are counted and end in a lock', async () => {
    const id = (db.prepare("SELECT id FROM users WHERE email = 'reception@ta-ims.local'").get() as { id: number }).id;
    db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(id);
    for (let i = 0; i < 5; i++) await login('reception@ta-ims.local', PW); // right password, deactivated: 403 each time, but counted
    expect((await login('reception@ta-ims.local', PW)).status).toBe(429);
  });

  it('change-password cannot be used to guess the current password without limit', async () => {
    const token = (await login('ta@ta-ims.local')).body.accessToken;
    const change = (current: string) => request(app).post('/api/auth/change-password').set('Authorization', `Bearer ${token}`).send({ currentPassword: current, newPassword: 'Brand#New123' });
    for (let i = 0; i < 5; i++) expect((await change('wrong-guess-1')).status).toBe(400);
    expect((await change(PW)).status).toBe(429); // even the right one is refused while locked
  });
});
