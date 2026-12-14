import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, map, Observable, of, shareReplay, tap, throwError } from 'rxjs';
import { SKIP_ERROR_TOAST } from '../interceptors/tokens';
import { API_BASE } from '../models/api';
import type { SessionUser } from '../models/role';
import { SessionService } from './session.service';

interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: SessionUser;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private refreshing$: Observable<string> | null = null;

  /** The login form shows its own inline error, so the global toast is skipped. */
  login(email: string, password: string): Observable<SessionUser> {
    return this.http
      .post<AuthResponse>(`${API_BASE}/auth/login`, { email, password }, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) })
      .pipe(
        tap((r) => this.session.setSession(r.accessToken, r.user, r.refreshToken)),
        map((r) => r.user),
      );
  }

  /**
   * Changes the signed-in user's own password. The server ends every session on success (including this one), so the local
   * session is cleared and the user is sent to sign in with the new password.
   */
  changePassword(currentPassword: string, newPassword: string): Observable<void> {
    return this.http
      .post<void>(`${API_BASE}/auth/change-password`, { currentPassword, newPassword }, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) })
      .pipe(
        tap(() => {
          this.session.clear();
          void this.router.navigate(['/login'], { queryParams: { reason: 'password-changed' } });
        }),
      );
  }

  /** Ends the server session, then always clears the local one, even if the server cannot be reached. */
  logout(): void {
    const finish = () => {
      this.session.clear();
      void this.router.navigate(['/login']);
    };
    if (!this.session.isAuthenticated()) return finish();
    this.http
      .post(`${API_BASE}/auth/logout`, {}, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) })
      .pipe(
        catchError(() => of(null)),
        finalize(finish),
      )
      .subscribe();
  }

  /**
   * Gets a new access token with the refresh token. Concurrent callers share one request, because a refresh
   * token works only once. Errors mean the session is over.
   */
  refresh(): Observable<string> {
    const refreshToken = this.session.refreshToken();
    if (!refreshToken) return throwError(() => new Error('No refresh token'));
    if (!this.refreshing$) {
      this.refreshing$ = this.http
        .post<AuthResponse>(`${API_BASE}/auth/refresh`, { refreshToken }, { context: new HttpContext().set(SKIP_ERROR_TOAST, true) })
        .pipe(
          tap((r) => this.session.updateTokens(r.accessToken, r.refreshToken, r.user)),
          map((r) => r.accessToken),
          finalize(() => (this.refreshing$ = null)),
          shareReplay(1),
        );
    }
    return this.refreshing$;
  }
}
