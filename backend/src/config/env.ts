import 'dotenv/config';
import crypto from 'node:crypto';

const nodeEnv = process.env.NODE_ENV ?? 'development';

function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (nodeEnv === 'production') {
    throw new Error('JWT_SECRET must be set when NODE_ENV=production');
  }
  // Development only: a fresh secret per start (tokens die on restart, like the in-memory DB).
  return crypto.randomBytes(48).toString('hex');
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT ?? 3000),
  databaseName: 'ta_ims',
  jwtSecret: resolveJwtSecret(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '15m',
  refreshTokenDays: Number(process.env.REFRESH_TOKEN_DAYS ?? 7),
  loginMaxAttempts: Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5),
  loginLockoutMinutes: Number(process.env.LOGIN_LOCKOUT_MINUTES ?? 15),
  // Resumes are stored here under random names. The database is in memory, so the folder is emptied at start-up.
  uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  maxResumeBytes: Number(process.env.MAX_RESUME_BYTES ?? 5 * 1024 * 1024),
  /** Set TRUST_PROXY=1 behind one reverse proxy so the login throttle sees each client's own address, not the proxy's. */
  trustProxy: process.env.TRUST_PROXY === undefined || process.env.TRUST_PROXY === '' ? false : Number.isNaN(Number(process.env.TRUST_PROXY)) ? process.env.TRUST_PROXY === 'true' : Number(process.env.TRUST_PROXY),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:4200',
  adminEmail: process.env.ADMIN_EMAIL ?? 'admin@ta-ims.local',
  adminPassword: process.env.ADMIN_PASSWORD || undefined,
  defaultTimezone: process.env.DEFAULT_TIMEZONE ?? 'Asia/Kolkata',
  // Sample data for trying the screens. Off by default and never enabled in production.
  seedDemoData: process.env.SEED_DEMO_DATA === 'true' && nodeEnv !== 'production',
  demoPassword: process.env.DEMO_PASSWORD || undefined,
};
