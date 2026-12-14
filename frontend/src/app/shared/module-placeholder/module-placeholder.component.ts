import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { PageHeaderComponent } from '../page-header/page-header.component';

/**
 * Honest stand-in for a module that has not been built yet. It has no forms or buttons, so nothing
 * on it can look functional when it is not. Each module replaces its route's component when built.
 */
@Component({
  selector: 'app-module-placeholder',
  imports: [MatIconModule, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header [title]="title" />
    <div class="app-card note">
      <mat-icon>construction</mat-icon>
      <div>
        <strong>Not built yet.</strong>
        <p>{{ summary }}</p>
        <p class="ref">Specification: <code>{{ module }}/requirements.md</code></p>
      </div>
    </div>
  `,
  styles: `
    .note { display: flex; gap: 16px; align-items: flex-start; }
    mat-icon { color: var(--status-warning-fg); }
    p { margin: 6px 0 0; color: var(--app-muted); }
    .ref code { background: var(--app-bg); padding: 1px 6px; border-radius: 6px; }
  `,
})
export class ModulePlaceholderComponent {
  private readonly data = inject(ActivatedRoute).snapshot.data;
  protected readonly title = (this.data['title'] as string) ?? 'Module';
  protected readonly summary = (this.data['summary'] as string) ?? '';
  protected readonly module = (this.data['module'] as string) ?? '';
}
