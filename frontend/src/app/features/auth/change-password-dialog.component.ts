import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, Validators, type ValidationErrors } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { ApiError } from '../../core/models/api';
import { AuthService } from '../../core/services/auth.service';
import { passwordValidators } from '../users/password-validators';

/** Passing means the two new-password fields agree and the new password is not the old one. */
const consistent = (g: AbstractControl): ValidationErrors | null => {
  const current = g.get('currentPassword')?.value as string;
  const next = g.get('newPassword')?.value as string;
  const again = g.get('confirmPassword')?.value as string;
  const errors: ValidationErrors = {};
  if (again && next !== again) errors['mismatch'] = true;
  if (next && current && next === current) errors['same'] = true;
  return Object.keys(errors).length ? errors : null;
};

/** Own-password change. The server ends every session on success, so the user signs in again with the new password. */
@Component({
  selector: 'app-change-password-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Change password</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content class="content">
        <p>You will be signed out everywhere and asked to sign in with the new password.</p>
        @if (serverError()) { <div class="form-error" role="alert">{{ serverError() }}</div> }
        <mat-form-field appearance="outline">
          <mat-label>Current password</mat-label>
          <input matInput type="password" formControlName="currentPassword" autocomplete="current-password" />
          @if (form.controls.currentPassword.errors; as e) {
            <mat-error>{{ e['server'] ? currentError() : 'Enter your current password' }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>New password</mat-label>
          <input matInput type="password" formControlName="newPassword" autocomplete="new-password" />
          <mat-hint>At least 8 characters, with a letter and a number</mat-hint>
          @if (form.controls.newPassword.errors; as e) {
            <mat-error>
              @if (e['required']) { Password is required }
              @else if (e['minlength']) { Password must be at least 8 characters }
              @else if (e['letter']) { Password must contain a letter }
              @else if (e['number']) { Password must contain a number }
              @else { Invalid password }
            </mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Confirm new password</mat-label>
          <input matInput type="password" formControlName="confirmPassword" autocomplete="new-password" />
          @if (form.controls.confirmPassword.touched && form.controls.confirmPassword.invalid) { <mat-error>Confirm the new password</mat-error> }
        </mat-form-field>
        @if (form.touched && form.errors?.['mismatch']) { <div class="problem" role="alert">The new passwords do not match.</div> }
        @if (form.touched && form.errors?.['same']) { <div class="problem" role="alert">The new password must be different from the current one.</div> }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : 'Change password' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(420px, 80vw); }
    p { margin: 0 0 16px; color: var(--app-muted); }
    mat-form-field { width: 100%; }
    .form-error, .problem { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class ChangePasswordDialogComponent {
  private readonly ref = inject(MatDialogRef<ChangePasswordDialogComponent, boolean>);
  private readonly auth = inject(AuthService);

  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  /** The server's message when the current password is wrong, shown on that field. */
  protected readonly currentError = signal<string | null>(null);

  protected readonly form = new FormGroup(
    {
      currentPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      newPassword: new FormControl('', { nonNullable: true, validators: passwordValidators() }),
      confirmPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    },
    { validators: consistent },
  );

  protected save(): void {
    this.form.markAllAsTouched();
    this.currentError.set(null);
    if (this.form.invalid) return;
    const { currentPassword, newPassword } = this.form.getRawValue();
    this.saving.set(true);
    this.serverError.set(null);
    this.auth.changePassword(currentPassword, newPassword).subscribe({
      next: () => this.ref.close(true),
      error: (e: unknown) => {
        this.saving.set(false);
        const body = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        const onCurrent = body?.details?.find((d) => d.field === 'currentPassword');
        if (onCurrent) {
          this.currentError.set(onCurrent.message);
          // mat-error only shows for an invalid control, so the server's verdict is put on the control itself
          this.form.controls.currentPassword.setErrors({ server: true });
          this.form.controls.currentPassword.markAsTouched();
        }
        else this.serverError.set(body?.details?.map((d) => d.message).join(' ') || body?.message || 'Could not change the password.');
      },
    });
  }
}
