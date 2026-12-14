import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators, type AbstractControl, type ValidationErrors } from '@angular/forms';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, debounceTime, merge, of, switchMap } from 'rxjs';
import type { ApiError } from '../../core/models/api';
import { ToastService } from '../../core/services/toast.service';
import { SchedulingService, type Person } from '../scheduling/scheduling.service';
import { WalkInsService, type MatchedCandidate, type WalkInResult } from './walkins.service';

const notBlank = (c: AbstractControl): ValidationErrors | null => (typeof c.value === 'string' && c.value.length > 0 && !c.value.trim() ? { required: true } : null);
const mobileOk = (c: AbstractControl): ValidationErrors | null => {
  const digits = String(c.value ?? '').replace(/\D/g, '');
  return !c.value || (digits.length >= 10 && digits.length <= 15 && /^[+\d\s()-]+$/.test(c.value)) ? null : { mobile: true };
};

/**
 * Registers a walk-in. The arrival time is not a field: the server records it when the form is saved.
 * While typing, the email and mobile are checked against existing candidates so the person is reused, not duplicated.
 */
@Component({
  selector: 'app-walkin-form-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Add walk-in candidate</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content class="content">
        @if (formError()) { <div class="form-error" role="alert">{{ formError() }}</div> }
        @if (match(); as m) {
          <div class="match" role="status">
            <strong>Existing candidate found:</strong> {{ m.fullName }} ({{ m.code }}), {{ m.position }}.
            The existing record will be used and no new candidate is created.
          </div>
        }
        <p class="muted">Arrival time is recorded automatically when you save.</p>
        <mat-form-field appearance="outline">
          <mat-label>Candidate name</mat-label>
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
            <mat-label>Contact number</mat-label>
            <input matInput formControlName="mobile" autocomplete="off" placeholder="+91 98765 43210" />
            @if (err('mobile'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
        </div>
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Position</mat-label>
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
            <mat-label>Interviewer (optional)</mat-label>
            <mat-select formControlName="interviewerId">
              <mat-option [value]="null">Assign later</mat-option>
              @for (p of interviewers(); track p.id) { <mat-option [value]="p.id">{{ p.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Interview round</mat-label>
            <input matInput formControlName="round" placeholder="Walk-in Round" maxlength="100" />
          </mat-form-field>
        </div>
        <mat-form-field appearance="outline">
          <mat-label>Panel members (optional)</mat-label>
          <mat-select formControlName="panelIds" multiple>
            @for (p of panelChoices(); track p.id) { <mat-option [value]="p.id">{{ p.name }}</mat-option> }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Additional notes</mat-label>
          <textarea matInput formControlName="notes" rows="2" maxlength="1000"></textarea>
        </mat-form-field>
        <p class="muted">With an interviewer, a one-hour round starts in the next few minutes. TA can schedule a specific time later instead.</p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">{{ saving() ? 'Registering…' : 'Register arrival' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(580px, 84vw); }
    mat-form-field { width: 100%; }
    .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0 12px; }
    .muted { color: var(--app-muted); font-size: 13px; margin: 0 0 12px; }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
    .match { background: var(--status-info-bg); color: var(--status-info-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class WalkInFormDialogComponent implements OnInit {
  private readonly ref = inject(MatDialogRef<WalkInFormDialogComponent, WalkInResult>);
  private readonly service = inject(WalkInsService);
  private readonly scheduling = inject(SchedulingService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly match = signal<MatchedCandidate | null>(null);
  protected readonly departments = signal<Array<{ id: number; name: string }>>([]);
  protected readonly interviewers = signal<Person[]>([]);
  protected readonly panelChoices = signal<Person[]>([]);

  protected readonly form = new FormGroup({
    fullName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), notBlank] }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    mobile: new FormControl('', { nonNullable: true, validators: [Validators.required, mobileOk] }),
    position: new FormControl('', { nonNullable: true, validators: [Validators.required, notBlank] }),
    departmentId: new FormControl<number | null>(null),
    interviewerId: new FormControl<number | null>(null),
    panelIds: new FormControl<number[]>([], { nonNullable: true }),
    round: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
  });

  ngOnInit(): void {
    this.service.departments().subscribe((p) => this.departments.set(p.content));
    this.scheduling.interviewers().subscribe((list) => { this.interviewers.set(list); this.panelChoices.set(list); });

    // The panel cannot include the lead interviewer.
    this.form.controls.interviewerId.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((id) => {
      this.panelChoices.set(this.interviewers().filter((p) => p.id !== id));
      this.form.controls.panelIds.setValue(this.form.controls.panelIds.value.filter((p) => p !== id));
    });

    // Existing-candidate prompt: look up as soon as a valid email or mobile is typed.
    const { email, mobile } = this.form.controls;
    merge(email.valueChanges, mobile.valueChanges).pipe(
      debounceTime(400),
      switchMap(() => {
        const e = email.valid ? email.value.trim() : '';
        const m = mobile.valid ? mobile.value.trim() : '';
        return e || m ? this.service.match(e, m).pipe(catchError(() => of({ candidate: null }))) : of({ candidate: null });
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((r) => this.match.set(r.candidate));
  }

  protected err(name: 'fullName' | 'email' | 'mobile' | 'position'): string | null {
    const c = this.form.controls[name];
    if (!c.errors || !(c.touched || c.dirty)) return null;
    if (c.errors['server']) return (c.errors['server'] as string).trim() || null;
    if (c.errors['required']) return { fullName: 'Enter the candidate name', email: 'Enter an email address', mobile: 'Enter a contact number', position: 'Enter the position' }[name];
    if (c.errors['minlength']) return 'Enter at least 2 characters';
    if (c.errors['email']) return 'Enter a valid email address';
    if (c.errors['mobile']) return 'Enter a valid number (10 to 15 digits)';
    return 'Invalid value';
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.formError.set(null);
    this.service.register({
      fullName: v.fullName.trim(), email: v.email.trim(), mobile: v.mobile.trim(), position: v.position.trim(), departmentId: v.departmentId,
      interviewerId: v.interviewerId, panelIds: v.interviewerId ? v.panelIds.filter((id) => id !== v.interviewerId) : [], round: v.round.trim() || null, notes: v.notes.trim() || null,
    }).subscribe({
      next: (r) => {
        this.toast.success(r.candidate.existing ? `Arrival recorded for ${r.candidate.fullName} (${r.candidate.code})` : `Walk-in registered (${r.candidate.code})`);
        this.ref.close(r);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const err = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        const conflict = e instanceof HttpErrorResponse && e.status === 409;
        const left: string[] = [];
        for (const d of err?.details ?? []) {
          const c = (this.form.controls as Record<string, AbstractControl>)[d.field];
          // Conflicts (busy interviewer, already checked in, mismatched records) read as sentences, so they go in the banner.
          if (c && !conflict) c.setErrors({ ...(c.errors ?? {}), server: d.message });
        }
        if (conflict || !err?.details?.length) left.push(err?.message ?? 'Could not register the walk-in.');
        this.formError.set(left.length ? left.join(' ') : null);
      },
    });
  }
}
