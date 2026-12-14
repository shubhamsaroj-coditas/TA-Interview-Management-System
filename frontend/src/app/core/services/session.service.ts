import { Injectable, computed, signal } from '@angular/core';
import type { Role, SessionUser } from '../models/role';

const STORAGE_KEY = 'ta_ims_session';

interface StoredSession {
  token: string;
  refreshToken: string;
  user: SessionUser;
}

/**
 * Holds the signed-in user and tokens. AuthService calls setSession(); guards, interceptors and the menu
 * only read from here. Kept in sessionStorage so closing the tab signs the user out.
 * Server-side checks remain the real protection.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly state = signal<StoredSession | null>(this.read());

  readonly user = computed(() => this.state()?.user ?? null);
  readonly token = computed(() => this.state()?.token ?? null);
  readonly refreshToken = computed(() => this.state()?.refreshToken ?? null);
  readonly isAuthenticated = computed(() => this.state() !== null);

  setSession(token: string, user: SessionUser, refreshToken = ''): void {
    this.persist({ token, refreshToken, user });
  }

  /** Replaces the tokens after a refresh while keeping the user. */
  updateTokens(token: string, refreshToken: string, user?: SessionUser): void {
    const current = this.state();
    if (!current) return;
    this.persist({ token, refreshToken, user: user ?? current.user });
  }

  clear(): void {
    this.state.set(null);
    sessionStorage.removeItem(STORAGE_KEY);
  }

  hasAnyRole(roles: readonly Role[] | undefined): boolean {
    if (!roles || roles.length === 0) return this.isAuthenticated();
    const mine = this.user()?.roles ?? [];
    return mine.some((r) => roles.includes(r));
  }

  private persist(session: StoredSession): void {
    this.state.set(session);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }

  private read(): StoredSession | null {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as StoredSession) : null;
    } catch {
      return null;
    }
  }
}
