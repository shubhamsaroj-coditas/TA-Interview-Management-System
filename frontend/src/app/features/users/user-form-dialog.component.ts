import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import type { ApiError } from '../../core/models/api';
import { ROLES, ROLE_LABELS } from '../../core/models/role';
import { ToastService } from '../../core/services/toast.service';
import { passwordValidators } from './password-validators';
import { UsersService, type UserDto } from './users.service';

/** Add or edit a user. Pass a user to edit; pass nothing to create. Closes with the saved user. */
@Component({
  selector: 'app-user-form-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggleModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ user ? 'Edit user' : 'Add user' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content class="content">
        @if (formError()) {
          <div class="form-error" role="alert">{{ formError() }}</div>
        }
        <mat-form-field appearance="outline">
          <mat-label>Full name</mat-label>
          <input matInput formControlName="fullName" autocomplete="off" />
          @if (form.controls.fullName.errors) { <mat-error>{{ errorOf('fullName') }}</mat-error> }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Email</mat-label>
          <input matInput type="email" formControlName="email" autocomplete="off" />
          @if (form.controls.email.errors) { <mat-error>{{ errorOf('email') }}</mat-error> }
        </mat-form-field>

        @if (!user) {
          <mat-form-field appearance="outline">
            <mat-label>Initial password</mat-label>
            <input matInput type="password" formControlName="password" autocomplete="new-password" />
            <mat-hint>At least 8 characters, with a letter and a number</mat-hint>
            @if (form.controls.password.errors) { <mat-error>{{ errorOf('password') }}</mat-error> }
          </mat-form-field>
        }

        <mat-form-field appearance="outline">
          <mat-label>Roles</mat-label>
          <mat-select formControlName="roles" multiple>
            @for (role of roles; track role) {
              <mat-option [value]="role">{{ labels[role] }}</mat-option>
            }
          </mat-select>
          @if (form.controls.roles.errors) { <mat-error>{{ errorOf('roles') }}</mat-error> }
        </mat-form-field>

        @if (!user) {
          <mat-slide-toggle formControlName="active">Account active</mat-slide-toggle>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : 'Save' }}</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content { display: flex; flex-direction: column; gap: 4px; min-width: min(420px, 80vw); padding-top: 8px !important; }
    mat-form-field { width: 100%; }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class UserFormDialogComponent {
  protected readonly user = inject<UserDto | null>(MAT_DIALOG_DATA, { optional: true });
  private readonly ref = inject(MatDialogRef<UserFormDialogComponent, UserDto>);
  private readonly users = inject(UsersService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);

  protected readonly roles = ROLES;
  protected readonly labels = ROLE_LABELS;
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    fullName: [this.user?.fullName ?? '', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    email: [this.user?.email ?? '', [Validators.required, Validators.email]],
    password: ['', this.user ? [] : passwordValidators()],
    roles: [this.user?.roles ?? ([] as typeof ROLES[number][]), [Validators.required, Validators.minLength(1)]],
    active: [this.user?.active ?? true],
  });

  protected errorOf(name: 'fullName' | 'email' | 'password' | 'roles'): string {
    const errors = this.form.controls[name].errors ?? {};
    if (errors['server']) return String(errors['server']);
    if (errors['required'] || errors['minlength'] && name === 'roles') return name === 'roles' ? 'Select at least one role' : 'This field is required';
    if (errors['email']) return 'Enter a valid email address';
    if (errors['minlength']) return name === 'password' ? 'Password must be at least 8 characters' : 'Too short';
    if (errors['letter']) return 'Password must contain a letter';
    if (errors['number']) return 'Password must contain a number';
    return 'Invalid value';
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.formError.set(null);
    const request = this.user
      ? this.users.update(this.user.id, { fullName: v.fullName.trim(), email: v.email.trim(), roles: v.roles })
      : this.users.create({ fullName: v.fullName.trim(), email: v.email.trim(), password: v.password, roles: v.roles, active: v.active });
    request.subscribe({
      next: (saved) => {
        this.toast.success(this.user ? 'User updated' : 'User created');
        this.ref.close(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.showServerError(e);
      },
    });
  }

  /** Puts field-level server messages (duplicate email, weak password) next to the field. */
  private showServerError(e: unknown): void {
    if (!(e instanceof HttpErrorResponse)) return this.formError.set('Could not save. Please try again.');
    const body = e.error as Partial<ApiError> | null;
    let placed = false;
    for (const d of body?.details ?? []) {
      const control = this.form.get(d.field);
      if (control) {
        control.setErrors({ server: d.message });
        control.markAsTouched();
        placed = true;
      }
    }
    if (!placed) this.formError.set(e.status === 0 ? 'Cannot reach the server.' : (body?.message ?? 'Could not save. Please try again.'));
  }
}
