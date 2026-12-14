import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { SKIP_ERROR_TOAST, SKIP_LOADING } from '../../core/interceptors/tokens';
import { API_BASE, type Page } from '../../core/models/api';

export interface AppNotification {
  id: number;
  type: string;
  title: string;
  message: string;
  link: string | null;
  read: boolean;
  createdAt: string;
  readAt: string | null;
}

export type NotificationPage = Page<AppNotification> & { unreadCount: number };

/** The signed-in user's own notifications. The server decides whose they are; nothing here names a user. */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly http = inject(HttpClient);
  private readonly url = `${API_BASE}/notifications`;

  readonly items = signal<AppNotification[]>([]);
  readonly unread = signal(0);
  readonly failed = signal(false);

  /** Background refreshes show no spinner and no error toast. */
  private readonly quiet = () => new HttpContext().set(SKIP_LOADING, true).set(SKIP_ERROR_TOAST, true);

  refresh(): void {
    this.http.get<NotificationPage>(this.url, { params: { size: 15 }, context: this.quiet() }).subscribe({
      next: (p) => {
        this.items.set(p.content);
        this.unread.set(p.unreadCount);
        this.failed.set(false);
      },
      error: () => this.failed.set(true),
    });
  }

  markRead(n: AppNotification): Observable<AppNotification> {
    return this.http.post<AppNotification>(`${this.url}/${n.id}/read`, {}, { context: this.quiet() }).pipe(
      tap((saved) => {
        this.items.update((list) => list.map((x) => (x.id === saved.id ? saved : x)));
        if (!n.read) this.unread.update((c) => Math.max(0, c - 1));
      }),
    );
  }

  markAllRead(): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${this.url}/read-all`, {}, { context: this.quiet() }).pipe(
      tap(() => {
        this.items.update((list) => list.map((x) => ({ ...x, read: true })));
        this.unread.set(0);
      }),
    );
  }

  clear(): void {
    this.items.set([]);
    this.unread.set(0);
  }
}
