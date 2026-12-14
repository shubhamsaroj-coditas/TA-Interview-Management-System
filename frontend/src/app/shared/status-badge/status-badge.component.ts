import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { STATUS_SETS, type StatusKind } from '../status/status';

/** Professional status pill. Colour and text both carry the meaning, so it is readable without colour. */
@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [class]="'tone-' + style().tone">{{ style().label }}</span>`,
  styles: `
    .badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; line-height: 20px; white-space: nowrap; }
    .tone-neutral { color: var(--status-neutral-fg); background: var(--status-neutral-bg); }
    .tone-info { color: var(--status-info-fg); background: var(--status-info-bg); }
    .tone-success { color: var(--status-success-fg); background: var(--status-success-bg); }
    .tone-warning { color: var(--status-warning-fg); background: var(--status-warning-bg); }
    .tone-danger { color: var(--status-danger-fg); background: var(--status-danger-bg); }
    .tone-purple { color: var(--status-purple-fg); background: var(--status-purple-bg); }
  `,
})
export class StatusBadgeComponent {
  readonly kind = input.required<StatusKind>();
  readonly status = input.required<string>();

  protected readonly style = computed(
    () => STATUS_SETS[this.kind()][this.status()] ?? { label: this.status(), tone: 'neutral' as const },
  );
}
