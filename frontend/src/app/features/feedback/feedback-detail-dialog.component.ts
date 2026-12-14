import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { RATING_LABELS, type Feedback } from './feedback.service';

/** One piece of feedback in full. */
@Component({
  selector: 'app-feedback-detail-dialog',
  imports: [MatDialogModule, MatButtonModule, StatusBadgeComponent, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ f.candidateName }} <span class="sub">{{ f.round }}</span></h2>
    <mat-dialog-content class="content">
      <dl>
        <dt>Interviewer</dt><dd>{{ f.interviewerName }}</dd>
        <dt>Interview</dt><dd>{{ f.interviewStart | localDateTime }}</dd>
        <dt>Submitted</dt><dd>{{ f.submittedAt | localDateTime }}</dd>
        <dt>Recommendation</dt><dd><app-status-badge kind="recommendation" [status]="f.recommendation" /></dd>
        <dt>Technical skills</dt><dd>{{ f.technicalRating }} / 5 ({{ label(f.technicalRating) }})</dd>
        <dt>Communication</dt><dd>{{ f.communicationRating }} / 5 ({{ label(f.communicationRating) }})</dd>
        <dt>Problem-solving</dt><dd>{{ f.problemSolvingRating }} / 5 ({{ label(f.problemSolvingRating) }})</dd>
        <dt>Overall</dt><dd><strong>{{ f.overallRating }} / 5</strong> ({{ label(f.overallRating) }})</dd>
      </dl>
      <h3>Comments</h3>
      <p class="comments">{{ f.comments || 'No comments.' }}</p>
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button mat-dialog-close>Close</button></mat-dialog-actions>
  `,
  styles: `
    .content { min-width: min(520px, 84vw); }
    .sub { font-size: 13px; font-weight: 500; color: var(--app-muted); margin-left: 8px; }
    dl { display: grid; grid-template-columns: 150px 1fr; gap: 6px 12px; margin: 0 0 8px; }
    dt { color: var(--app-muted); } dd { margin: 0; }
    h3 { font-size: 15px; margin: 16px 0 6px; }
    .comments { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
  `,
})
export class FeedbackDetailDialogComponent {
  protected readonly f = inject<Feedback>(MAT_DIALOG_DATA);
  protected label(n: number): string {
    return RATING_LABELS[n - 1] ?? '';
  }
}
