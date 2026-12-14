import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import type { StatusTone } from '../status/status';

/** Rounded summary card used on the dashboards. */
@Component({
  selector: 'app-stat-card',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app-card stat">
      <div class="icon" [class]="'tone-' + tone()"><mat-icon>{{ icon() }}</mat-icon></div>
      <div>
        <div class="value">{{ value() }}</div>
        <div class="label">{{ label() }}</div>
      </div>
    </div>
  `,
  styles: `
    .stat { display: flex; gap: 16px; align-items: center; }
    .icon { width: 48px; height: 48px; border-radius: 12px; display: grid; place-items: center; }
    .value { font-size: 28px; font-weight: 600; line-height: 1.1; }
    .label { color: var(--app-muted); font-size: 13px; margin-top: 2px; }
    .tone-neutral { color: var(--status-neutral-fg); background: var(--status-neutral-bg); }
    .tone-info { color: var(--status-info-fg); background: var(--status-info-bg); }
    .tone-success { color: var(--status-success-fg); background: var(--status-success-bg); }
    .tone-warning { color: var(--status-warning-fg); background: var(--status-warning-bg); }
    .tone-danger { color: var(--status-danger-fg); background: var(--status-danger-bg); }
    .tone-purple { color: var(--status-purple-fg); background: var(--status-purple-bg); }
  `,
})
export class StatCardComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly icon = input('analytics');
  readonly tone = input<StatusTone>('info');
}
