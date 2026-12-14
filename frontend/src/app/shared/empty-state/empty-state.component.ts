import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-empty-state',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty">
      <mat-icon>{{ icon() }}</mat-icon>
      <h3>{{ title() }}</h3>
      @if (message()) {
        <p>{{ message() }}</p>
      }
      <ng-content />
    </div>
  `,
  styles: `
    .empty { text-align: center; padding: 48px 16px; color: var(--app-muted); }
    mat-icon { font-size: 40px; width: 40px; height: 40px; margin-bottom: 8px; }
    h3 { margin: 0 0 4px; color: var(--app-text); font-weight: 500; }
    p { margin: 0 0 12px; }
  `,
})
export class EmptyStateComponent {
  readonly title = input('Nothing to show');
  readonly message = input<string>();
  readonly icon = input('inbox');
}
