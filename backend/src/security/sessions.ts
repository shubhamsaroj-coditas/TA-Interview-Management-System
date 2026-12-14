import crypto from 'node:crypto';
import { env } from '../config/env.js';
import type { Db } from '../db/database.js';
import { signAccessToken } from './auth.js';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
}

/** Only a hash of the refresh token is stored, so a database leak does not expose usable tokens. */
const hashToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');

/** `expiresAt` is passed on rotation so a session has one absolute lifetime from sign-in and cannot be renewed forever. */
export function createSession(db: Db, userId: number, expiresAtOverride?: string): Tokens {
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  const expiresAt = expiresAtOverride ?? new Date(Date.now() + env.refreshTokenDays * 86_400_000).toISOString();
  const info = db
    .prepare('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)')
    .run(userId, hashToken(refreshToken), expiresAt);
  return { accessToken: signAccessToken(userId, Number(info.lastInsertRowid)), refreshToken, tokenType: 'Bearer' };
}

export function revokeSession(db: Db, sessionId: number): void {
  db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(new Date().toISOString(), sessionId);
}

/** Ends every session of a user (deactivation, password reset). */
export function revokeAllSessions(db: Db, userId: number): void {
  db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(new Date().toISOString(), userId);
}

/**
 * Exchanges a refresh token for a new session (rotation): the old one is revoked, so a stolen token
 * can be used at most once. Returns null if the token is unknown, used, expired or the user is inactive.
 */
export function rotateSession(db: Db, refreshToken: string): { tokens: Tokens; userId: number } | null {
  const row = db
    .prepare(
      `SELECT rt.id, rt.user_id AS userId, rt.expires_at AS expiresAt FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = ? AND rt.revoked_at IS NULL AND rt.expires_at > ? AND u.active = 1`,
    )
    .get(hashToken(refreshToken), new Date().toISOString()) as { id: number; userId: number; expiresAt: string } | undefined;
  if (!row) return null;
  return db.transaction(() => {
    revokeSession(db, row.id);
    return { tokens: createSession(db, row.userId, row.expiresAt), userId: row.userId };
  })();
}
