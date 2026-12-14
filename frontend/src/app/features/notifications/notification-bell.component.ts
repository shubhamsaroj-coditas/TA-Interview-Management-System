import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { ToastService } from '../../core/services/toast.service';
import { NotificationsService, type AppNotification } from './notifications.service';

/** How often the list is refreshed while the app is open. */
export const NOTIFICATION_REFRESH_MS = 30_000;

/** Bell with an unread badge and the latest notifications. Refreshes itself, so new events appear without a reload. */
@Component({
  selector: 'app-notification-bell',
  imports: [MatMenuModule, MatIconModule, MatButtonModule, MatBadgeModule, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button mat-icon-button [matMenuTriggerFor]="panel" (menuOpened)="service.refresh()" [attr.aria-label]="label()" class="bell">
      <mat-icon [matBadge]="service.unread() > 99 ? '99+' : service.unread()" [matBadgeHidden]="service.unread() === 0" matBadgeColor="warn" matBadgeSize="small" aria-hidden="false">notifications</mat-icon>
    </button>
    <mat-menu #panel="matMenu" class="notification-panel" xPosition="before">
      <div class="panel" (click)="$event.stopPropagation()" (keydown)="$event.stopPropagation()" tabindex="-1">
        <div class="head">
          <strong>Notifications</strong>
          <button mat-button type="button" [disabled]="service.unread() === 0" (click)="markAll()">Mark all as read</button>
        </div>
        @if (service.failed() && service.items().length === 0) {
          <p class="empty">Could not load notifications.</p>
        } @else if (service.items().length === 0) {
          <p class="empty">You have no notifications.</p>
        }
        @for (n of service.items(); track n.id) {
          <button type="button" class="item" [class.unread]="!n.read" (click)="open(n)">
            <span class="dot" aria-hidden="true"></span>
            <span class="text">
              <span class="title">{{ n.title }}@if (!n.read) { <span class="visually-hidden"> (unread)</span> }</span>
              <span class="message">{{ n.message }}</span>
              <span class="time">{{ n.createdAt | localDateTime }}</span>
            </span>
          </button>
        }
      </div>
    </mat-menu>
  `,
  styles: `
    .panel { width: 100%; max-height: 70vh; overflow-y: auto; }
    .head { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px 8px 16px; border-bottom: 1px solid var(--app-border); position: sticky; top: 0; background: var(--mat-menu-container-color, #fff); }
    .empty { padding: 20px 16px; color: var(--app-muted); margin: 0; }
    .item { display: flex; gap: 10px; width: 100%; text-align: left; border: 0; border-bottom: 1px solid var(--app-border); background: transparent; padding: 10px 16px; cursor: pointer; font: inherit; color: inherit; }
    .item:hover, .item:focus-visible { background: var(--app-surface-alt, #f4f6fa); }
    .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; margin-top: 7px; background: transparent; }
    .unread .dot { background: var(--status-info-fg, #1a56db); }
    .text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .title { font-weight: 500; }
    .unread .title { font-weight: 700; }
    .message { font-size: 13px; overflow-wrap: anywhere; }
    .time { font-size: 12px; color: var(--app-muted); }
    .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  `,
})
export class NotificationBellComponent implements OnInit {
  protected readonly service = inject(NotificationsService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly trigger = viewChild.required(MatMenuTrigger);

  protected label(): string {
    const n = this.service.unread();
    return n ? `Notifications, ${n} unread` : 'Notifications';
  }

  ngOnInit(): void {
    this.service.refresh();
    const timer = setInterval(() => this.service.refresh(), NOTIFICATION_REFRESH_MS);
    this.destroyRef.onDestroy(() => {
      clearInterval(timer);
      this.service.clear();
    });
  }

  /** Marks it read, then opens the page it is about. */
  protected open(n: AppNotification): void {
    const go = () => {
      this.trigger().closeMenu(); // clicks inside the panel do not close it by themselves
      if (n.link) void this.router.navigateByUrl(n.link);
    };
    if (n.read) return go();
    this.service.markRead(n).subscribe({ next: go, error: go });
  }

  protected markAll(): void {
    this.service.markAllRead().subscribe({ error: () => this.toast.error('Could not mark the notifications as read. Try again.') });
  }
}
