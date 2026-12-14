import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { ApiError } from '../../core/models/api';
import { ToastService } from '../../core/services/toast.service';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { FeedbackService, RATING_LABELS, RECOMMENDATIONS, type Feedback, type PendingFeedback, type Recommendation } from './feedback.service';

type RatingField = 'technicalRating' | 'communicationRating' | 'problemSolvingRating' | 'overallRating';

/** Feedback for one completed interview. The submission time is set by the server. */
@Component({
  selector: 'app-feedback-form-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Interview feedback</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content class="content">
        @if (formError()) { <div class="form-error" role="alert">{{ formError() }}</div> }
        <div class="summary">
          <div><span>Candidate</span>{{ interview.candidateName }} ({{ interview.candidateCode }})</div>
          <div><span>Round</span>{{ interview.round }}</div>
          <div><span>Interview</span>{{ interview.interviewStart | localDateTime }}</div>
        </div>
        <div class="ratings">
          @for (r of ratingFields; track r.name) {
            <mat-form-field appearance="outline">
              <mat-label>{{ r.label }}</mat-label>
              <mat-select [formControlName]="r.name">
                @for (n of scale; track n) { <mat-option [value]="n">{{ n }} – {{ labels[n - 1] }}</mat-option> }
              </mat-select>
              @if (err(r.name); as e) { <mat-error>{{ e }}</mat-error> }
            </mat-form-field>
          }
        </div>
        <mat-form-field appearance="outline">
          <mat-label>Feedback comments</mat-label>
          <textarea matInput formControlName="comments" rows="4" maxlength="2000"></textarea>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Final recommendation</mat-label>
          <mat-select formControlName="recommendation">
            @for (o of recommendations; track o.value) { <mat-option [value]="o.value">{{ o.label }}</mat-option> }
          </mat-select>
          @if (form.controls.recommendation.touched && form.controls.recommendation.invalid) { <mat-error>Choose a final recommendation</mat-error> }
        </mat-form-field>
        <p class="muted">You can submit feedback once for this interview. It is visible only to you, Admin and TA.</p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">{{ saving() ? 'Submitting…' : 'Submit feedback' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(560px, 84vw); }
    mat-form-field { width: 100%; }
    .summary { display: grid; gap: 4px; background: var(--app-surface-alt, #f4f6fa); border-radius: 10px; padding: 10px 14px; margin-bottom: 16px; font-size: 14px; }
    .summary span { display: inline-block; width: 80px; color: var(--app-muted); }
    .ratings { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0 12px; }
    .muted { color: var(--app-muted); font-size: 13px; margin: 0; }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class FeedbackFormDialogComponent {
  protected readonly interview = inject<PendingFeedback>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<FeedbackFormDialogComponent, Feedback>);
  private readonly service = inject(FeedbackService);
  private readonly toast = inject(ToastService);

  protected readonly scale = [1, 2, 3, 4, 5];
  protected readonly labels = RATING_LABELS;
  protected readonly recommendations = RECOMMENDATIONS;
  protected readonly ratingFields: Array<{ name: RatingField; label: string }> = [
    { name: 'technicalRating', label: 'Technical skills' },
    { name: 'communicationRating', label: 'Communication' },
    { name: 'problemSolvingRating', label: 'Problem-solving' },
    { name: 'overallRating', label: 'Overall rating' },
  ];
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly form = new FormGroup({
    technicalRating: new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(5)]),
    communicationRating: new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(5)]),
    problemSolvingRating: new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(5)]),
    overallRating: new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(5)]),
    comments: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
    recommendation: new FormControl<Recommendation | null>(null, [Validators.required]),
  });

  protected err(name: RatingField): string | null {
    const c = this.form.controls[name];
    return c.touched && c.invalid ? 'Choose a rating from 1 to 5' : null;
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.formError.set(null);
    this.service
      .submit({
        interviewId: this.interview.interviewId,
        technicalRating: v.technicalRating!,
        communicationRating: v.communicationRating!,
        problemSolvingRating: v.problemSolvingRating!,
        overallRating: v.overallRating!,
        comments: v.comments.trim() || null,
        recommendation: v.recommendation!,
      })
      .subscribe({
        next: (saved) => {
          this.toast.success('Feedback submitted');
          this.ref.close(saved);
        },
        error: (e: unknown) => {
          this.saving.set(false);
          const err = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
          this.formError.set(err?.details?.map((d) => d.message).join(' ') || err?.message || 'Could not submit the feedback.');
        },
      });
  }
}
