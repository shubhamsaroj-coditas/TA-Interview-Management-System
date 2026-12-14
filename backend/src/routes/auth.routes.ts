import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { Db } from '../db/database.js';
import { AppError, forbidden, unauthorized, validationError } from '../errors/AppError.js';
import { authenticate, loadUser } from '../security/auth.js';
import { LoginThrottle } from '../security/loginThrottle.js';
import { hashPassword, verifyPassword } from '../security/passwords.js';
import { createSession, revokeAllSessions, revokeSession, rotateSession } from '../security/sessions.js';
import { recordAudit } from '../utils/audit.js';
import { nowUtc } from '../utils/time.js';
import { passwordField } from '../validation/passwords.js';
import { validate } from '../validation/validate.js';

const loginBody = z.object({
  email: z.string().trim().min(1, 'Email is required').max(254),
  password: z.string().min(1, 'Password is required').max(200),
});
const refreshBody = z.object({ refreshToken: z.string().min(1, 'Refresh token is required') });
const changePasswordBody = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: passwordField,
});

// Compared against when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = hashPassword('not-a-real-password');

export function authRoutes(db: Db, throttle = new LoginThrottle(env.loginMaxAttempts, env.loginLockoutMinutes * 60_000)): Router {
  const router = Router();

  router.post('/login', validate({ body: loginBody }), (req, res) => {
    const { email, password } = req.body as z.infer<typeof loginBody>;
    const key = `${email.toLowerCase()}|${req.ip}`;

    const wait = throttle.retryAfterSeconds(key);
    if (wait > 0) {
      res.setHeader('Retry-After', String(wait));
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', `Too many failed sign-in attempts. Try again in ${Math.ceil(wait / 60)} minute(s).`);
    }

    const row = db.prepare('SELECT id, password_hash AS hash, active FROM users WHERE email = ?').get(email) as
      | { id: number; hash: string; active: number }
      | undefined;
    const passwordOk = verifyPassword(password, row?.hash ?? DUMMY_HASH) && !!row;

    // Same message for unknown email and wrong password: no hint which field was wrong.
    if (!passwordOk || !row) {
      throttle.recordFailure(key);
      throw unauthorized('Invalid email or password');
    }
    if (!row.active) {
      throttle.recordFailure(key); // guessing against a deactivated account is throttled like any other
      throw forbidden('This account has been deactivated. Contact an administrator.');
    }

    throttle.recordSuccess(key);
    const tokens = createSession(db, row.id);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowUtc(), row.id);
    res.json({ ...tokens, user: loadUser(db, row.id) });
  });

  router.post('/refresh', validate({ body: refreshBody }), (req, res) => {
    const { refreshToken } = req.body as z.infer<typeof refreshBody>;
    const rotated = rotateSession(db, refreshToken);
    if (!rotated) throw unauthorized('Session has ended. Please sign in again.');
    res.json({ ...rotated.tokens, user: loadUser(db, rotated.userId) });
  });

  router.post('/logout', authenticate(db), (req, res) => {
    revokeSession(db, req.sessionId!);
    res.status(204).end();
  });

  router.get('/me', authenticate(db), (req, res) => {
    res.json(req.user);
  });

  router.post('/change-password', authenticate(db), validate({ body: changePasswordBody }), (req, res) => {
    const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordBody>;
    // A stolen access token must not be able to guess the current password without limit.
    const key = `password-change:${req.user!.id}|${req.ip}`;
    const wait = throttle.retryAfterSeconds(key);
    if (wait > 0) {
      res.setHeader('Retry-After', String(wait));
      throw new AppError(429, 'TOO_MANY_ATTEMPTS', `Too many failed attempts. Try again in ${Math.ceil(wait / 60)} minute(s).`);
    }
    const row = db.prepare('SELECT password_hash AS hash FROM users WHERE id = ?').get(req.user!.id) as { hash: string };
    if (!verifyPassword(currentPassword, row.hash)) {
      throttle.recordFailure(key);
      throw validationError([{ field: 'currentPassword', message: 'Current password is incorrect' }]);
    }
    throttle.recordSuccess(key);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user!.id);
      revokeAllSessions(db, req.user!.id);
      recordAudit(db, { entityType: 'User', entityId: req.user!.id, action: 'PASSWORD_CHANGED', performedBy: req.user!.id });
    })();
    // All sessions (including this one) end; the user signs in again with the new password.
    res.status(204).end();
  });

  return router;
}
