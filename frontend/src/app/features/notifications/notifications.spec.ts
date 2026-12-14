import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_REFRESH_MS, NotificationBellComponent } from './notification-bell.component';
import { HttpClient } from '@angular/common/http';
import { NotificationsService, type AppNotification } from './notifications.service';

const n = (id: number, read = false, over: Partial<AppNotification> = {}): AppNotification => ({
  id, type: 'CANDIDATE_ARRIVED', title: `Title ${id}`, message: `Message ${id}`, link: '/entry-exit', read, createdAt: '2026-03-10T05:00:00.000Z', readAt: read ? '2026-03-10T06:00:00.000Z' : null, ...over,
});

describe('NotificationBellComponent', () => {
  beforeEach(() => { TestBed.resetTestingModule(); vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  function setup(items: AppNotification[]) {
    const state = { items: [...items] };
    const http = { post: vi.fn((url: string) => of(url.endsWith('read-all') ? { updated: 1 } : { ...state.items.find((x) => url.includes(`/${x.id}/`))!, read: true, readAt: 'now' })) };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: HttpClient, useValue: http }] });
    const s = TestBed.inject(NotificationsService) as any;
    s.refresh = vi.fn(() => { s.items.set(state.items); s.unread.set(state.items.filter((x) => !x.read).length); });
    s.http = http;
    const f = TestBed.createComponent(NotificationBellComponent);
    f.detectChanges();
    return { f, s, state, cmp: f.componentInstance as any, el: f.nativeElement as HTMLElement };
  }

  it('NTF-08: the badge shows the unread count and the button name says so', () => {
    const { el } = setup([n(1), n(2), n(3, true)]);
    expect(el.querySelector('.mat-badge-content')?.textContent?.trim()).toBe('2');
    expect(el.querySelector('button')?.getAttribute('aria-label')).toBe('Notifications, 2 unread');
  });

  it('shows no badge when everything is read', () => {
    const { el } = setup([n(1, true)]);
    expect(el.querySelector('.mat-badge-hidden')).not.toBeNull();
    expect(el.querySelector('button')?.getAttribute('aria-label')).toBe('Notifications');
  });

  it('NTF-09: opening an unread notification marks it read, lowers the count and goes to its page', () => {
    const { s, cmp } = setup([n(1), n(2)]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    cmp.open(s.items()[0]);
    expect(s.http.post.mock.calls[0][0]).toContain('/1/read');
    expect(s.unread()).toBe(1);
    expect(s.items()[0].read).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/entry-exit');
  });

  it('an already-read notification just navigates, with no request', () => {
    const { s, cmp } = setup([n(1, true)]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    cmp.open(s.items()[0]);
    expect(s.http.post).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/entry-exit');
  });

  it('still navigates if marking read fails', () => {
    const { s, cmp } = setup([n(1)]);
    s.http.post = vi.fn(() => throwError(() => new Error('x')));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    cmp.open(s.items()[0]);
    expect(navigate).toHaveBeenCalled();
  });

  it('NTF-10: mark all read clears the badge', () => {
    const { s, cmp } = setup([n(1), n(2), n(3)]);
    cmp.markAll();
    expect(s.unread()).toBe(0);
    expect(s.items().every((x: AppNotification) => x.read)).toBe(true);
  });

  it('NTF-11: refreshes on load and then on a timer, so new items appear without a reload', () => {
    const { s, state } = setup([n(1)]);
    expect(s.refresh).toHaveBeenCalledTimes(1);
    state.items = [n(2), n(1)];
    vi.advanceTimersByTime(NOTIFICATION_REFRESH_MS);
    expect(s.refresh).toHaveBeenCalledTimes(2);
    expect(s.unread()).toBe(2);
    vi.advanceTimersByTime(NOTIFICATION_REFRESH_MS * 2);
    expect(s.refresh).toHaveBeenCalledTimes(4);
  });

  it('stops refreshing and clears its data when the user leaves (sign-out)', () => {
    const { f, s } = setup([n(1)]);
    f.destroy();
    vi.advanceTimersByTime(NOTIFICATION_REFRESH_MS * 3);
    expect(s.refresh).toHaveBeenCalledTimes(1);
    expect(s.items()).toEqual([]);
    expect(s.unread()).toBe(0);
  });
});
