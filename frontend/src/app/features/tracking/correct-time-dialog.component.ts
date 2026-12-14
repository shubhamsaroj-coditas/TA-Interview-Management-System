import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { ApiError } from '../../core/models/api';
import { TimezoneService } from '../../core/services/timezone.service';
import { ToastService } from '../../core/services/toast.service';
import { TrackingService, type CorrectableField, type TrackingRow } from './tracking.service';
import { fromZonedInput, toZonedInput } from './zoned-time';

interface Choice {
  key: string;
  label: string;
  field: CorrectableField;
  interviewId?: number;
  current: string;
}

/** Admin-only correction of a recorded time. A reason is mandatory and the change goes into the audit history. */
@Component({
  selector: 'app-correct-time-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Correct a time · {{ row.candidateName }}</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="content">
        @if (choices.length === 0) {
          <p class="muted">No times have been recorded for this visit yet.</p>
        } @else {
          @if (serverError()) { <div class="form-error" role="alert">{{ serverError() }}</div> }
          <mat-form-field appearance="outline">
            <mat-label>Which time</mat-label>
            <mat-select formControlName="key" (selectionChange)="pick($event.value)">
              @for (c of choices; track c.key) { <mat-option [value]="c.key">{{ c.label }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>New date and time ({{ tz.timezone() }})</mat-label>
            <input matInput type="datetime-local" formControlName="value" />
            @if (form.controls.value.hasError('required')) { <mat-error>Enter the corrected time</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Reason for the correction</mat-label>
            <textarea matInput rows="2" formControlName="reason" maxlength="500"></textarea>
            @if (form.controls.reason.hasError('required')) { <mat-error>A reason is required</mat-error> }
            @else if (form.controls.reason.hasError('minlength')) { <mat-error>Enter at least 3 characters</mat-error> }
          </mat-form-field>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        @if (choices.length) { <button mat-flat-button type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : 'Save correction' }}</button> }
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(460px, 80vw); }
    mat-form-field { width: 100%; }
    .muted { color: var(--app-muted); }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class CorrectTimeDialogComponent {
  protected readonly row = inject<TrackingRow>(MAT_DIALOG_DATA);
  protected readonly tz = inject(TimezoneService);
  private readonly ref = inject(MatDialogRef<CorrectTimeDialogComponent, TrackingRow>);
  private readonly service = inject(TrackingService);
  private readonly toast = inject(ToastService);

  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly choices: Choice[] = this.buildChoices();
  protected readonly form = inject(FormBuilder).nonNullable.group({
    key: [this.choices[0]?.key ?? '', Validators.required],
    value: [this.choices[0] ? toZonedInput(this.choices[0].current, this.tz.timezone()) : '', Validators.required],
    reason: ['', [Validators.required, Validators.minLength(3), Validators.pattern(/\S/)]],
  });

  private buildChoices(): Choice[] {
    const out: Choice[] = [];
    const r = this.row;
    if (r.entryTime) out.push({ key: 'entry', label: 'Entry (check-in)', field: 'entryTime', current: r.entryTime });
    for (const i of r.interviews) {
      if (i.actualStart) out.push({ key: `s${i.id}`, label: `${i.round}: interview start`, field: 'interviewStart', interviewId: i.id, current: i.actualStart });
      if (i.actualEnd) out.push({ key: `e${i.id}`, label: `${i.round}: interview end`, field: 'interviewEnd', interviewId: i.id, current: i.actualEnd });
    }
    if (r.exitTime) out.push({ key: 'exit', label: 'Exit (check-out)', field: 'exitTime', current: r.exitTime });
    return out;
  }

  protected pick(key: string): void {
    const c = this.choices.find((x) => x.key === key);
    if (c) this.form.controls.value.setValue(toZonedInput(c.current, this.tz.timezone()));
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { key, value, reason } = this.form.getRawValue();
    const choice = this.choices.find((c) => c.key === key)!;
    const utc = fromZonedInput(value, this.tz.timezone());
    if (!utc) {
      this.serverError.set('Enter a valid date and time.');
      return;
    }
    this.saving.set(true);
    this.serverError.set(null);
    this.service.correct(this.row.visitId, { field: choice.field, value: utc, reason: reason.trim(), interviewId: choice.interviewId }).subscribe({
      next: (updated) => {
        this.toast.success('Time corrected');
        this.ref.close(updated);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const body = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        this.serverError.set(body?.details?.map((d) => d.message).join(' ') || body?.message || 'Could not save the correction.');
      },
    });
  }
}
