import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { ApiError } from '../../core/models/api';
import { ToastService } from '../../core/services/toast.service';
import { DashboardService, type ScheduleRow } from './dashboard.service';

/** Cancels an interview. A reason is required; the dialog doubles as the confirmation step. */
@Component({
  selector: 'app-cancel-interview-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Cancel interview?</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="content">
        <p>
          <strong>{{ row.candidateName }}</strong> · {{ row.round }}. This cannot be undone; the reason is recorded in the audit log.
        </p>
        @if (serverError()) { <div class="form-error" role="alert">{{ serverError() }}</div> }
        <mat-form-field appearance="outline">
          <mat-label>Reason for cancelling</mat-label>
          <textarea matInput rows="3" formControlName="reason" maxlength="500"></textarea>
          @if (form.controls.reason.hasError('required')) {
            <mat-error>A reason is required</mat-error>
          } @else if (form.controls.reason.hasError('minlength')) {
            <mat-error>Enter at least 3 characters</mat-error>
          }
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Keep interview</button>
        <button mat-flat-button class="destructive" type="submit" [disabled]="saving()">{{ saving() ? 'Cancelling…' : 'Cancel interview' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(440px, 80vw); }
    p { margin: 0 0 16px; color: var(--app-muted); }
    mat-form-field { width: 100%; }
    .destructive { --mat-button-filled-container-color: #b42318; --mat-button-filled-label-text-color: #fff; }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class CancelInterviewDialogComponent {
  protected readonly row = inject<ScheduleRow>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<CancelInterviewDialogComponent, boolean>);
  private readonly service = inject(DashboardService);
  private readonly toast = inject(ToastService);

  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    reason: ['', [Validators.required, Validators.minLength(3), Validators.pattern(/\S{1}/)]],
  });

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.serverError.set(null);
    this.service.cancel(this.row.id, this.form.getRawValue().reason.trim()).subscribe({
      next: () => {
        this.toast.success('Interview cancelled');
        this.ref.close(true);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const body = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        this.serverError.set(body?.details?.map((d) => d.message).join(' ') || body?.message || 'Could not cancel the interview.');
      },
    });
  }
}
