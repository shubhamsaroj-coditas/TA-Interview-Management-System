import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { EmptyStateComponent } from '../empty-state/empty-state.component';

/** Used for 403 (no permission) and 404 (unknown page). Content comes from route data. */
@Component({
  selector: 'app-message-page',
  imports: [EmptyStateComponent, MatButtonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-empty-state [icon]="icon" [title]="title" [message]="message">
      <a mat-flat-button routerLink="/dashboard">Back to dashboard</a>
    </app-empty-state>
  `,
})
export class MessagePageComponent {
  private readonly data = inject(ActivatedRoute).snapshot.data;
  protected readonly icon = (this.data['icon'] as string) ?? 'info';
  protected readonly title = (this.data['title'] as string) ?? '';
  protected readonly message = (this.data['message'] as string) ?? '';
}
