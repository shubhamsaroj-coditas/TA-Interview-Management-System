import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { ChangePasswordDialogComponent } from './change-password-dialog.component';

function setup(change = vi.fn((_a: string, _b: string) => of(undefined))) {
  const close = vi.fn();
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: { changePassword: change } }, { provide: MatDialogRef, useValue: { close } }] });
  const f = TestBed.createComponent(ChangePasswordDialogComponent);
  f.detectChanges();
  return { f, cmp: f.componentInstance as any, change, close, el: f.nativeElement as HTMLElement };
}
const ok = { currentPassword: 'OldPass123', newPassword: 'NewPass456', confirmPassword: 'NewPass456' };

describe('ChangePasswordDialogComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('requires every field and does not call the server when invalid', () => {
    const { cmp, change } = setup();
    cmp.save();
    expect(change).not.toHaveBeenCalled();
    expect(cmp.form.controls.currentPassword.invalid).toBe(true);
    expect(cmp.form.controls.newPassword.invalid).toBe(true);
    expect(cmp.form.controls.confirmPassword.invalid).toBe(true);
  });

  it('enforces the password rule on the new password', () => {
    const { cmp, change } = setup();
    for (const weak of ['short1', 'allletters', '12345678']) {
      cmp.form.patchValue({ ...ok, newPassword: weak, confirmPassword: weak });
      cmp.save();
      expect(cmp.form.controls.newPassword.invalid).toBe(true);
    }
    expect(change).not.toHaveBeenCalled();
  });

  it('refuses a confirmation that does not match, and a new password equal to the current one', () => {
    const { cmp, change } = setup();
    cmp.form.patchValue({ ...ok, confirmPassword: 'Different789' });
    cmp.save();
    expect(cmp.form.errors?.['mismatch']).toBe(true);
    cmp.form.patchValue({ currentPassword: 'SamePass123', newPassword: 'SamePass123', confirmPassword: 'SamePass123' });
    cmp.save();
    expect(cmp.form.errors?.['same']).toBe(true);
    expect(change).not.toHaveBeenCalled();
  });

  it('sends the current and new password, and closes on success', () => {
    const { cmp, change, close } = setup();
    cmp.form.patchValue(ok);
    cmp.save();
    expect(change).toHaveBeenCalledWith('OldPass123', 'NewPass456');
    expect(close).toHaveBeenCalledWith(true);
  });

  it('shows a wrong current password on that field and stays open', () => {
    const e = new HttpErrorResponse({ status: 400, error: { details: [{ field: 'currentPassword', message: 'Current password is incorrect' }] } });
    const { cmp, close } = setup(vi.fn(() => throwError(() => e)));
    cmp.form.patchValue(ok);
    cmp.save();
    expect(cmp.currentError()).toBe('Current password is incorrect');
    expect(cmp.form.controls.currentPassword.errors).toEqual({ server: true }); // so the field really shows the message
    cmp.form.controls.currentPassword.setValue('Another1pass');
    expect(cmp.form.controls.currentPassword.errors).toBeNull(); // typing again clears it
    expect(cmp.serverError()).toBeNull();
    expect(cmp.saving()).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it('shows any other server message in the banner', () => {
    const e = new HttpErrorResponse({ status: 500, error: { message: 'Something broke' } });
    const { cmp } = setup(vi.fn(() => throwError(() => e)));
    cmp.form.patchValue(ok);
    cmp.save();
    expect(cmp.serverError()).toBe('Something broke');
  });
});

describe('AuthService.changePassword', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('ends the local session and sends the user to sign in again', async () => {
    const { HttpClient } = await import('@angular/common/http');
    const post = vi.fn((_url: string, ..._rest: unknown[]) => of(undefined));
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: HttpClient, useValue: { post } }] });
    const { SessionService } = await import('../../core/services/session.service');
    const session = TestBed.inject(SessionService);
    session.setSession('t', { id: 1, email: 'u@test.local', fullName: 'U', roles: ['TA'] }, 'r');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    TestBed.inject(AuthService).changePassword('Old1pass', 'New1pass').subscribe();
    expect(post.mock.calls[0]?.[0]).toBe('/api/auth/change-password');
    expect(session.isAuthenticated()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'password-changed' } });
  });
});
