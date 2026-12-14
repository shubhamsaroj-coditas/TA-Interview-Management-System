import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators, type AbstractControl, type ValidationErrors } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { ApiError } from '../../core/models/api';
import { SessionService } from '../../core/services/session.service';
import { ToastService } from '../../core/services/toast.service';
import { InterviewersService, type Interviewer, type LinkableUser } from './interviewers.service';

const notBlank = (c: AbstractControl): ValidationErrors | null => (typeof c.value === 'string' && c.value.length > 0 && !c.value.trim() ? { required: true } : null);
const contactOk = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  if (!v) return null;
  const digits = v.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 && /^[+\d\s()-]+$/.test(v) ? null : { contact: true };
};
const skillsOk = (c: AbstractControl): ValidationErrors | null => {
  const list = String(c.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length > 20 ? { many: true } : list.some((s) => s.length > 40) ? { long: true } : null;
};

/** Add or edit an interviewer. Skills are typed comma separated. Linking a login account is offered to Admin only. */
@Component({
  selector: 'app-interviewer-form-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ interviewer ? 'Edit interviewer' : 'Add interviewer' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content class="content">
        @if (formError()) { <div class="form-error" role="alert">{{ formError() }}</div> }
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Employee ID</mat-label>
            <input matInput formControlName="employeeId" autocomplete="off" maxlength="30" />
            @if (err('employeeId'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Name</mat-label>
            <input matInput formControlName="name" autocomplete="off" maxlength="100" />
            @if (err('name'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
        </div>
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Email</mat-label>
            <input matInput type="email" formControlName="email" autocomplete="off" />
            @if (err('email'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Contact number</mat-label>
            <input matInput formControlName="contact" autocomplete="off" />
            @if (err('contact'); as e) { <mat-error>{{ e }}</mat-error> }
          </mat-form-field>
        </div>
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Department</mat-label>
            <mat-select formControlName="departmentId">
              <mat-option [value]="null">Not set</mat-option>
              @for (d of departments(); track d.id) { <mat-option [value]="d.id">{{ d.name }}</mat-option> }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Designation</mat-label>
            <input matInput formControlName="designation" maxlength="100" />
          </mat-form-field>
        </div>
        <mat-form-field appearance="outline">
          <mat-label>Skills / expertise</mat-label>
          <input matInput formControlName="skills" placeholder="Angular, Node.js, System design" />
          <mat-hint>Separate skills with commas</mat-hint>
          @if (err('skills'); as e) { <mat-error>{{ e }}</mat-error> }
        </mat-form-field>
        @if (isAdmin) {
          <mat-form-field appearance="outline" class="link">
            <mat-label>Linked user account</mat-label>
            <mat-select formControlName="userId">
              <mat-option [value]="null">Not linked</mat-option>
              @for (u of users(); track u.id) { <mat-option [value]="u.id">{{ u.fullName }} ({{ u.email }})</mat-option> }
            </mat-select>
            <mat-hint>Lets this person sign in and see their own interviews. Only users with the Interviewer role are listed.</mat-hint>
          </mat-form-field>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : interviewer ? 'Save changes' : 'Add interviewer' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(580px, 84vw); }
    mat-form-field { width: 100%; }
    .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0 12px; }
    .link { margin-top: 12px; }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class InterviewerFormDialogComponent {
  protected readonly interviewer = inject<Interviewer | null>(MAT_DIALOG_DATA, { optional: true });
  private readonly ref = inject(MatDialogRef<InterviewerFormDialogComponent, Interviewer>);
  private readonly service = inject(InterviewersService);
  private readonly toast = inject(ToastService);
  protected readonly isAdmin = inject(SessionService).hasAnyRole(['ADMIN']);

  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly departments = signal<Array<{ id: number; name: string }>>([]);
  protected readonly users = signal<LinkableUser[]>([]);

  protected readonly form = new FormGroup({
    employeeId: new FormControl(this.interviewer?.employeeId ?? '', { nonNullable: true, validators: [Validators.required, Validators.pattern(/^[A-Za-z0-9._-]+$/)] }),
    name: new FormControl(this.interviewer?.name ?? '', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), notBlank] }),
    email: new FormControl(this.interviewer?.email ?? '', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    contact: new FormControl(this.interviewer?.contact ?? '', { nonNullable: true, validators: [contactOk] }),
    departmentId: new FormControl<number | null>(this.interviewer?.departmentId ?? null),
    designation: new FormControl(this.interviewer?.designation ?? '', { nonNullable: true }),
    skills: new FormControl((this.interviewer?.skills ?? []).join(', '), { nonNullable: true, validators: [skillsOk] }),
    userId: new FormControl<number | null>(this.interviewer?.userId ?? null),
  });

  constructor() {
    this.service.departments().subscribe((p) => this.departments.set(p.content));
    if (this.isAdmin) {
      this.service.linkableUsers(this.interviewer?.id).subscribe((list) => {
        // The account already linked to this person is "taken", so keep it as a choice.
        const cur = this.interviewer;
        this.users.set(cur?.userId && !list.some((u) => u.id === cur.userId) ? [{ id: cur.userId, fullName: cur.name, email: cur.userEmail ?? '' }, ...list] : list);
      });
    }
  }

  protected err(name: 'employeeId' | 'name' | 'email' | 'contact' | 'skills'): string | null {
    const c = this.form.controls[name];
    if (!c.errors || !(c.touched || c.dirty)) return null;
    if (c.errors['server']) return c.errors['server'];
    if (c.errors['required']) return { employeeId: 'Enter the employee ID', name: 'Enter the name', email: 'Enter an email address', contact: '', skills: '' }[name];
    if (c.errors['pattern']) return 'Use letters, numbers, dot, dash or underscore';
    if (c.errors['minlength']) return 'Enter at least 2 characters';
    if (c.errors['email']) return 'Enter a valid email address';
    if (c.errors['contact']) return 'Enter a valid number (10 to 15 digits)';
    if (c.errors['many']) return 'At most 20 skills';
    if (c.errors['long']) return 'A skill must be at most 40 characters';
    return 'Invalid value';
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const body = {
      employeeId: v.employeeId.trim(),
      name: v.name.trim(),
      email: v.email.trim(),
      contact: v.contact.trim() || null,
      departmentId: v.departmentId,
      designation: v.designation.trim() || null,
      skills: v.skills.split(',').map((s) => s.trim()).filter(Boolean),
      // Only Admin sees the link field; for others keep what is there so saving does not unlink.
      userId: this.isAdmin ? v.userId : (this.interviewer?.userId ?? null),
    };
    this.saving.set(true);
    this.formError.set(null);
    (this.interviewer ? this.service.update(this.interviewer.id, body) : this.service.create(body)).subscribe({
      next: (saved) => {
        this.toast.success(this.interviewer ? 'Interviewer updated' : 'Interviewer added');
        this.ref.close(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const err = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        const left: string[] = [];
        for (const d of err?.details ?? []) {
          const c = (this.form.controls as Record<string, AbstractControl>)[d.field];
          if (c) c.setErrors({ ...(c.errors ?? {}), server: d.message });
          else left.push(d.message);
        }
        if (!err?.details?.length) left.push(err?.message ?? 'Could not save the interviewer.');
        this.formError.set(left.length ? left.join(' ') : null);
      },
    });
  }
}
