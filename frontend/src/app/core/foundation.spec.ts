import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter, type ActivatedRouteSnapshot, type RouterStateSnapshot, UrlTree } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { menuFor, NAV_ITEMS } from './navigation';
import { SessionService } from './services/session.service';
import { LoadingService } from './services/loading.service';
import { TimezoneService } from './services/timezone.service';
import { authGuard, roleGuard } from './guards/auth.guards';
import { authInterceptor, errorInterceptor, loadingInterceptor } from './interceptors/http.interceptors';
import { LocalDateTimePipe } from '../shared/local-datetime.pipe';
import { STATUS_SETS } from '../shared/status/status';
import type { SessionUser } from './models/role';

const user = (roles: SessionUser['roles']): SessionUser => ({ id: 1, email: 'u@test.local', fullName: 'Test User', roles });

beforeEach(() => {
  sessionStorage.clear();
  TestBed.resetTestingModule();
});

describe('role-based menu (FND / AUTH-16)', () => {
  const labels = (roles: SessionUser['roles']) => menuFor(roles).map((i) => i.label);

  it('keeps the menu in the specified order', () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      'Dashboard', 'Interview Schedule', 'Candidate Management', 'Candidate Entry & Exit', 'Walk-In Candidates',
      'Interviewer & Panel Management', 'Interview Feedback', 'Reports', 'User Management', 'Settings',
    ]);
  });

  it('shows everything to Admin', () => expect(labels(['ADMIN'])).toHaveLength(10));

  it('hides admin-only and TA-only items from Reception', () => {
    const l = labels(['RECEPTION']);
    expect(l).not.toContain('User Management');
    expect(l).not.toContain('Settings');
    expect(l).not.toContain('Reports');
    expect(l).not.toContain('Interview Feedback');
    expect(l).toContain('Walk-In Candidates');
  });

  it('shows interviewers only what they need', () => {
    expect(labels(['INTERVIEWER'])).toEqual([
      'Dashboard', 'Interview Schedule', 'Candidate Management', 'Candidate Entry & Exit', 'Interview Feedback',
    ]);
  });

  it('does not show user management to the TA team', () => expect(labels(['TA'])).not.toContain('User Management'));
});

describe('SessionService', () => {
  it('stores and clears the session', () => {
    const s = TestBed.inject(SessionService);
    expect(s.isAuthenticated()).toBe(false);
    s.setSession('tok', user(['TA']));
    expect(s.isAuthenticated()).toBe(true);
    expect(s.token()).toBe('tok');
    expect(s.hasAnyRole(['TA', 'ADMIN'])).toBe(true);
    expect(s.hasAnyRole(['ADMIN'])).toBe(false);
    s.clear();
    expect(s.isAuthenticated()).toBe(false);
    expect(sessionStorage.getItem('ta_ims_session')).toBeNull();
  });

  it('restores a session after a page reload', () => {
    TestBed.inject(SessionService).setSession('tok', user(['ADMIN']));
    TestBed.resetTestingModule();
    expect(TestBed.inject(SessionService).user()?.roles).toEqual(['ADMIN']);
  });
});

describe('route guards (AUTH-17)', () => {
  const state = { url: '/users' } as RouterStateSnapshot;
  const route = (roles?: string[]) => ({ data: { roles } }) as unknown as ActivatedRouteSnapshot;
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  it('sends signed-out visitors to /login with a return URL', () => {
    const result = TestBed.runInInjectionContext(() => authGuard(route(), state)) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/login?returnUrl=%2Fusers');
  });

  it('lets signed-in users through', () => {
    TestBed.inject(SessionService).setSession('t', user(['TA']));
    expect(TestBed.runInInjectionContext(() => authGuard(route(), state))).toBe(true);
  });

  it('sends users without the role to /forbidden', () => {
    TestBed.inject(SessionService).setSession('t', user(['RECEPTION']));
    const result = TestBed.runInInjectionContext(() => roleGuard(route(['ADMIN']), state)) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/forbidden');
    expect(TestBed.runInInjectionContext(() => roleGuard(route(['ADMIN', 'RECEPTION']), state))).toBe(true);
  });
});

describe('HTTP interceptors', () => {
  const snackOpen = vi.fn();
  let http: HttpClient;
  let ctrl: HttpTestingController;

  beforeEach(() => {
    snackOpen.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor, loadingInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
        { provide: MatSnackBar, useValue: { open: snackOpen } },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  });

  it('adds the bearer token to API calls only', () => {
    TestBed.inject(SessionService).setSession('abc', user(['TA']));
    http.get('/api/departments').subscribe();
    http.get('https://example.com/x').subscribe();
    expect(ctrl.expectOne('/api/departments').request.headers.get('Authorization')).toBe('Bearer abc');
    expect(ctrl.expectOne('https://example.com/x').request.headers.has('Authorization')).toBe(false);
  });

  it('shows the loading indicator while a request is in flight', () => {
    const loading = TestBed.inject(LoadingService);
    http.get('/api/departments').subscribe();
    expect(loading.isLoading()).toBe(true);
    ctrl.expectOne('/api/departments').flush({});
    expect(loading.isLoading()).toBe(false);
  });

  it('ends the session and goes to /login on 401', () => {
    const session = TestBed.inject(SessionService);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    session.setSession('abc', user(['TA']));
    http.get('/api/departments').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/departments').flush({ message: 'x' }, { status: 401, statusText: 'Unauthorized' });
    expect(session.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'expired' } });
  });

  it('refreshes an expired access token once and repeats the request (AUTH-06)', () => {
    const session = TestBed.inject(SessionService);
    session.setSession('old', user(['TA']), 'refresh-1');
    let result: unknown;
    http.get('/api/departments').subscribe((r) => (result = r));
    ctrl.expectOne('/api/departments').flush({}, { status: 401, statusText: 'Unauthorized' });

    const refresh = ctrl.expectOne('/api/auth/refresh');
    expect(refresh.request.body).toEqual({ refreshToken: 'refresh-1' });
    refresh.flush({ accessToken: 'new', refreshToken: 'refresh-2', user: user(['TA']) });

    const retry = ctrl.expectOne('/api/departments');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
    retry.flush({ ok: true });
    expect(result).toEqual({ ok: true });
    expect(session.token()).toBe('new');
    expect(session.refreshToken()).toBe('refresh-2');
  });

  it('signs out when the refresh token is rejected', () => {
    const session = TestBed.inject(SessionService);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    session.setSession('old', user(['TA']), 'used');
    http.get('/api/departments').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/departments').flush({}, { status: 401, statusText: 'Unauthorized' });
    ctrl.expectOne('/api/auth/refresh').flush({ message: 'Session has ended' }, { status: 401, statusText: 'Unauthorized' });
    expect(session.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'expired' } });
  });

  it('does not treat a failed sign-in as an expired session', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    http.post('/api/auth/login', {}).subscribe({ error: () => undefined });
    ctrl.expectOne('/api/auth/login').flush({ message: 'Invalid email or password' }, { status: 401, statusText: 'Unauthorized' });
    expect(navigate).not.toHaveBeenCalled();
    expect(snackOpen).not.toHaveBeenCalled();
  });

  it('shows the server message in a toast for other errors', () => {
    http.get('/api/departments').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/departments').flush({ message: 'Candidate not found', details: [] }, { status: 404, statusText: 'Not Found' });
    expect(snackOpen).toHaveBeenCalledWith('Candidate not found', 'Close', expect.anything());
  });

  it('shows field messages for validation errors and a friendly message when offline', () => {
    http.get('/api/a').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/a').flush({ message: 'Validation failed', details: [{ field: 'email', message: 'Enter a valid email address' }] }, { status: 400, statusText: 'Bad Request' });
    expect(snackOpen).toHaveBeenLastCalledWith('Enter a valid email address', 'Close', expect.anything());
    http.get('/api/b').subscribe({ error: () => undefined });
    ctrl.expectOne('/api/b').error(new ProgressEvent('error'));
    expect(snackOpen).toHaveBeenLastCalledWith(expect.stringContaining('Cannot reach the server'), 'Close', expect.anything());
  });
});

describe('shared UI helpers', () => {
  it('formats UTC instants in the configured timezone (FND-05)', () => {
    const pipe = TestBed.runInInjectionContext(() => new LocalDateTimePipe());
    const tz = TestBed.inject(TimezoneService);
    tz.set('Asia/Kolkata');
    expect(pipe.transform('2026-12-14T04:30:00.000Z', 'time')).toBe('10:00');
    expect(pipe.transform('2026-12-14T20:00:00.000Z', 'date')).toBe('15 Dec 2026');
    tz.set('UTC');
    expect(pipe.transform('2026-12-14T04:30:00.000Z', 'time')).toBe('04:30');
    expect(pipe.transform(null)).toBe('—');
    expect(pipe.transform('not a date')).toBe('—');
  });

  it('defines every interview and visit status required by the specification', () => {
    expect(Object.keys(STATUS_SETS.visit)).toEqual(['EXPECTED', 'ARRIVED', 'WAITING', 'IN_PROGRESS', 'COMPLETED', 'CHECKED_OUT', 'NO_SHOW', 'CANCELLED']);
    expect(Object.keys(STATUS_SETS.interview)).toEqual(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW']);
  });
});
