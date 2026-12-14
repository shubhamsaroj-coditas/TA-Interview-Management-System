import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LatestOnly } from './latest-only';
import { authInterceptor, errorInterceptor } from './interceptors/http.interceptors';
import { AppSettingsService } from './services/app-settings.service';
import { SessionService } from './services/session.service';
import { LocalDateTimePipe } from '../shared/local-datetime.pipe';
import { TimezoneService } from './services/timezone.service';
import type { SessionUser } from './models/role';

const user: SessionUser = { id: 1, email: 'u@test.local', fullName: 'Test User', roles: ['TA'] };

describe('LatestOnly', () => {
  it('a slow earlier response never replaces a newer one', () => {
    const latest = new LatestOnly();
    const shown: string[] = [];
    const first = new Subject<string>();
    const second = new Subject<string>();
    first.pipe(latest.only()).subscribe((v) => shown.push(v));
    second.pipe(latest.only()).subscribe((v) => shown.push(v));
    second.next('new');
    first.next('old'); // the first request was cancelled when the second began
    expect(shown).toEqual(['new']);
  });

  it('a silent refresh is skipped while a user load is running, and does not cancel it', () => {
    const latest = new LatestOnly();
    const shown: string[] = [];
    const user$ = new Subject<string>();
    user$.pipe(latest.only()).subscribe((v) => shown.push(v));
    const poll$ = new Subject<string>();
    let pollSubscribed = false;
    poll$.pipe(latest.only(true)).subscribe(() => (pollSubscribed = true));
    poll$.next('poll');
    user$.next('user');
    expect(pollSubscribed).toBe(false);
    expect(shown).toEqual(['user']);
  });

  it('a user load cancels a silent refresh already in flight', () => {
    const latest = new LatestOnly();
    const shown: string[] = [];
    const poll$ = new Subject<string>();
    poll$.pipe(latest.only(true)).subscribe((v) => shown.push(v));
    const user$ = new Subject<string>();
    user$.pipe(latest.only()).subscribe((v) => shown.push(v));
    poll$.next('stale poll');
    user$.next('user');
    expect(shown).toEqual(['user']);
  });

  it('after a user load finishes, silent refreshes run again', () => {
    const latest = new LatestOnly();
    const user$ = new Subject<string>();
    user$.pipe(latest.only()).subscribe();
    user$.complete();
    const out: string[] = [];
    const poll$ = new Subject<string>();
    poll$.pipe(latest.only(true)).subscribe((v) => out.push(v));
    poll$.next('poll');
    expect(out).toEqual(['poll']);
  });
});

describe('error handling around token refresh', () => {
  const snackOpen = vi.fn();
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let closeAll: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.resetTestingModule();
    snackOpen.mockReset();
    closeAll = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
        { provide: MatSnackBar, useValue: { open: snackOpen } },
        { provide: MatDialog, useValue: { closeAll } },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  const expire = () => {
    TestBed.inject(SessionService).setSession('old', user, 'refresh-1');
    http.post('/api/users/5/unlock', {}).subscribe({ error: () => undefined });
    ctrl.expectOne('/api/users/5/unlock').flush({}, { status: 401, statusText: 'Unauthorized' });
  };

  it('an error from the repeated request is shown, not swallowed', () => {
    expire();
    ctrl.expectOne('/api/auth/refresh').flush({ accessToken: 'new', refreshToken: 'r2', user }, { status: 200, statusText: 'OK' });
    ctrl.expectOne('/api/users/5/unlock').flush({ message: 'Only Admin can do that' }, { status: 403, statusText: 'Forbidden' });
    expect(snackOpen).toHaveBeenCalledWith(expect.stringContaining('Only Admin can do that'), expect.anything(), expect.anything());
  });

  it('a network failure while refreshing keeps the session and says so', () => {
    expire();
    ctrl.expectOne('/api/auth/refresh').error(new ProgressEvent('error'), { status: 0, statusText: '' });
    expect(TestBed.inject(SessionService).isAuthenticated()).toBe(true);
    expect(snackOpen).toHaveBeenCalled();
  });

  it('a refused refresh ends the session once and closes open dialogs', () => {
    expire();
    ctrl.expectOne('/api/auth/refresh').flush({ message: 'x' }, { status: 401, statusText: 'Unauthorized' });
    expect(TestBed.inject(SessionService).isAuthenticated()).toBe(false);
    expect(closeAll).toHaveBeenCalledTimes(1);
  });
});

describe('timezone display and startup', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('the date pipe follows a timezone change for a value it already formatted', () => {
    TestBed.configureTestingModule({});
    const tz = TestBed.inject(TimezoneService);
    const pipe = TestBed.runInInjectionContext(() => new LocalDateTimePipe());
    tz.set('UTC');
    const before = pipe.transform('2026-01-15T04:00:00.000Z', 'time');
    tz.set('Asia/Kolkata');
    expect(before).toBe('04:00');
    expect(pipe.transform('2026-01-15T04:00:00.000Z', 'time')).toBe('09:30');
    expect((LocalDateTimePipe as unknown as { ɵpipe: { pure: boolean } }).ɵpipe.pure).toBe(false);
  });

  it('the app is marked ready after the settings load, and also when loading fails', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: MatSnackBar, useValue: { open: vi.fn() } }] });
    const settings = TestBed.inject(AppSettingsService);
    const ctrl = TestBed.inject(HttpTestingController);
    expect(settings.ready()).toBe(false);
    settings.load();
    ctrl.expectOne('/api/settings/public').flush({ timezone: 'UTC', waitingThresholdMinutes: 15, receptionCanAddWalkIns: false });
    expect(settings.ready()).toBe(true);
    expect(TestBed.inject(TimezoneService).timezone()).toBe('UTC');

    const again = TestBed.inject(AppSettingsService);
    again.ready.set(false);
    again.load();
    ctrl.expectOne('/api/settings/public').flush({}, { status: 500, statusText: 'err' });
    expect(again.ready()).toBe(true);
  });
});
