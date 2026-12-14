import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators, type AbstractControl, type ValidationErrors } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { ApiError } from '../../core/models/api';
import { ToastService } from '../../core/services/toast.service';
import { CandidatesService, type Candidate } from './candidates.service';

const SOURCES = ['Referral', 'LinkedIn', 'Job portal', 'Campus', 'Agency', 'Walk-in', 'Other'];

const notBlank = (c: AbstractControl): ValidationErrors | null => (typeof c.value === 'string' && c.value.length > 0 && !c.value.trim() ? { required: true } : null);
const mobileOk = (c: AbstractControl): ValidationErrors | null => {
  const digits = String(c.value ?? '').replace(/\D/g, '');
  return !c.value || (digits.length >= 10 && digits.length <= 15 && /^[+\d\s()-]+$/.test(c.value)) ? null : { mobile: true };
};

/** Add or edit a candidate. Pass a candidate to edit. Duplicate email or mobile is reported under the field. */
@Component({
  selector: 'app-candidate-form-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ candidate ? 'Edit candidate' : 'Add candidate' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content class="content">
        @if (formError()) { <div class="form-error" role="alert">{{ formError() }}</div> }
        @if (candidate) { <p class="muted">Candidate ID {{ candidate.code }}</p> }
        <mat-form-field appearance="outline">
          <mat-label>Full name</mat-label>
          <input matInput formControlName="fullName" autocomplete="off" maxlength="100" />
          @if (err('fullName'); as e) { <mat-error>{{ e }}</mat-error> }
        </mat-form-field>
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Email</mat-label>
            <input matInput type="email" formControlName="email" autocomplete="off" />
            @if (err('email'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Mobile number</mat-label>
            <input matInput formControlName="mobile" autocomplete="off" placeholder="+91 98765 43210" />
            @if (err('mobile'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
        </div>
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Position applied for</mat-label>
            <input matInput formControlName="position" maxlength="100" />
            @if (err('position'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Department</mat-label>
            <mat-select formControlName="departmentId">
              <mat-option [value]="null">Not set</mat-option>
              @for (d of departments(); track d.id) { <mat-option [value]="d.id">{{ d.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
        </div>
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Total experience (years)</mat-label>
            <input matInput type="number" step="0.5" min="0" max="60" formControlName="totalExperienceYears" />
            @if (err('totalExperienceYears'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Source</mat-label>
            <mat-select formControlName="source">
              <mat-option [value]="null">Not set</mat-option>
              @for (s of sources; track s) { <mat-option [value]="s">{{ s }}</mat-option> }
            </mat-select>
          </mat-form-field>
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : candidate ? 'Save changes' : 'Add candidate' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(560px, 84vw); }
    mat-form-field { width: 100%; }
    .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0 12px; }
    .muted { color: var(--app-muted); margin: 0 0 12px; }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class CandidateFormDialogComponent {
  protected readonly candidate = inject<Candidate | null>(MAT_DIALOG_DATA, { optional: true });
  private readonly ref = inject(MatDialogRef<CandidateFormDialogComponent, Candidate>);
  private readonly service = inject(CandidatesService);
  private readonly toast = inject(ToastService);

  protected readonly sources = SOURCES;
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly departments = signal<Array<{ id: number; name: string }>>([]);

  protected readonly form = new FormGroup({
    fullName: new FormControl(this.candidate?.fullName ?? '', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), notBlank] }),
    email: new FormControl(this.candidate?.email ?? '', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    mobile: new FormControl(this.candidate?.mobile ?? '', { nonNullable: true, validators: [Validators.required, mobileOk] }),
    position: new FormControl(this.candidate?.position ?? '', { nonNullable: true, validators: [Validators.required, notBlank] }),
    departmentId: new FormControl<number | null>(this.candidate?.departmentId ?? null),
    totalExperienceYears: new FormControl<number | null>(this.candidate?.totalExperienceYears ?? null, [Validators.min(0), Validators.max(60)]),
    source: new FormControl<string | null>(this.candidate?.source ?? null),
  });

  constructor() {
    this.service.departments().subscribe((p) => this.departments.set(p.content));
  }

  protected err(name: keyof typeof this.form.controls): string | null {
    const c = this.form.controls[name];
    if (!c.errors || !(c.touched || c.dirty)) return null;
    if (c.errors['server']) return (c.errors['server'] as string).trim() || null;
    if (c.errors['required']) return { fullName: 'Enter the full name', email: 'Enter an email address', mobile: 'Enter a mobile number', position: 'Enter the position' }[name as string] ?? 'Required';
    if (c.errors['minlength']) return 'Enter at least 2 characters';
    if (c.errors['email']) return 'Enter a valid email address';
    if (c.errors['mobile']) return 'Enter a valid mobile number (10 to 15 digits)';
    if (c.errors['min'] || c.errors['max']) return 'Use 0 to 60 years';
    return 'Invalid value';
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const body = {
      fullName: v.fullName.trim(), email: v.email.trim(), mobile: v.mobile.trim(), position: v.position.trim(),
      departmentId: v.departmentId, totalExperienceYears: v.totalExperienceYears === null || (v.totalExperienceYears as unknown) === '' ? null : Number(v.totalExperienceYears), source: v.source,
    };
    this.saving.set(true);
    this.formError.set(null);
    (this.candidate ? this.service.update(this.candidate.id, body) : this.service.create(body)).subscribe({
      next: (saved) => {
        this.toast.success(this.candidate ? 'Candidate updated' : `Candidate added (${saved.code})`);
        this.ref.close(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const err = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        const left: string[] = [];
        const conflict = e instanceof HttpErrorResponse && e.status === 409;
        for (const d of err?.details ?? []) {
          const c = (this.form.controls as Record<string, AbstractControl>)[d.field];
          // A duplicate message is long and names the existing candidate, so it goes in the banner; the field is only highlighted.
          if (c && conflict) { c.setErrors({ ...(c.errors ?? {}), server: ' ' }); left.push(d.message); }
          else if (c) c.setErrors({ ...(c.errors ?? {}), server: d.message });
          else left.push(d.message);
        }
        if (!err?.details?.length) left.push(err?.message ?? 'Could not save the candidate.');
        this.formError.set(left.length ? left.join(' ') : null);
        this.form.markAllAsTouched();
      },
    });
  }
}
