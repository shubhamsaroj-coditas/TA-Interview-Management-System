import jwt from 'jsonwebtoken';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import type { Db } from '../db/database.js';
import type { RoleName } from '../db/seed.js';
import { forbidden, unauthorized } from '../errors/AppError.js';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  roles: RoleName[];
}

interface TokenPayload {
  sub: string;
  /** Session id (row in refresh_tokens). Logging out or deactivating the user revokes the session. */
  sid: number;
}

export function signAccessToken(userId: number, sessionId: number): string {
  return jwt.sign({ sid: sessionId }, env.jwtSecret, {
    subject: String(userId),
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] }) as unknown as TokenPayload;
}

export function loadUser(db: Db, id: number): AuthUser | null {
  const user = db.prepare('SELECT id, email, full_name AS fullName, active FROM users WHERE id = ?').get(id) as
    | { id: number; email: string; fullName: string; active: number }
    | undefined;
  if (!user || !user.active) return null;
  const roles = (
    db
      .prepare('SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?')
      .all(id) as Array<{ name: RoleName }>
  ).map((r) => r.name);
  return { id: user.id, email: user.email, fullName: user.fullName, roles };
}

function isSessionActive(db: Db, sessionId: number, userId: number): boolean {
  const row = db
    .prepare('SELECT 1 AS ok FROM refresh_tokens WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?')
    .get(sessionId, userId, new Date().toISOString());
  return !!row;
}

/**
 * Requires a valid bearer token that belongs to a live session. Roles and active state are re-read from the
 * database on every request, so deactivating a user, changing a role or logging out takes effect immediately.
 */
export function authenticate(db: Db): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return next(unauthorized());
    try {
      const payload = verifyAccessToken(header.slice(7));
      const userId = Number(payload.sub);
      if (!payload.sid || !isSessionActive(db, payload.sid, userId)) return next(unauthorized('Session has ended'));
      const user = loadUser(db, userId);
      if (!user) return next(unauthorized('Account is not active'));
      req.user = user;
      req.sessionId = payload.sid;
      next();
    } catch {
      next(unauthorized('Invalid or expired token'));
    }
  };
}

/** Allows the request only if the user has at least one of the given roles. Use after authenticate(). */
export function requireRole(...allowed: RoleName[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!req.user.roles.some((r) => allowed.includes(r))) return next(forbidden());
    next();
  };
}
