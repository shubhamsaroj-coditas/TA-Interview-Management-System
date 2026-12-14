import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { ApiError } from '../../core/models/api';
import { ToastService } from '../../core/services/toast.service';
import { passwordValidators } from './password-validators';
import { UsersService, type UserDto } from './users.service';

@Component({
  selector: 'app-reset-password-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Reset password</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content class="content">
        <p>Set a new password for <strong>{{ user.fullName }}</strong>. They will be signed out everywhere.</p>
        @if (serverError()) { <div class="form-error" role="alert">{{ serverError() }}</div> }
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
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : 'Reset password' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(420px, 80vw); }
    p { margin: 0 0 16px; color: var(--app-muted); }
    mat-form-field { width: 100%; }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class ResetPasswordDialogComponent {
  protected readonly user = inject<UserDto>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<ResetPasswordDialogComponent, boolean>);
  private readonly users = inject(UsersService);
  private readonly toast = inject(ToastService);

  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly form = inject(FormBuilder).nonNullable.group({ newPassword: ['', passwordValidators()] });

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.serverError.set(null);
    this.users.resetPassword(this.user.id, this.form.getRawValue().newPassword).subscribe({
      next: () => {
        this.toast.success('Password reset');
        this.ref.close(true);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const body = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        this.serverError.set(body?.details?.map((d) => d.message).join(' ') || body?.message || 'Could not reset the password.');
      },
    });
  }
}
