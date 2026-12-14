import type { AuthUser } from '../security/auth.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionId?: number;
    }
  }
}

export {};
