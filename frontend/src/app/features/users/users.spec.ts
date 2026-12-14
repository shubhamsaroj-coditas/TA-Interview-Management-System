import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastService } from '../../core/services/toast.service';
import { UsersListComponent } from './users-list.component';
import { UsersService, type UserDto } from './users.service';

const user = (id: number, over: Partial<UserDto> = {}): UserDto => ({
  id, fullName: `User ${id}`, email: `u${id}@test.local`, active: true, roles: ['TA'], lastLoginAt: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...over,
});

function setup(rows: UserDto[]) {
  const svc: Record<string, any> = {
    list: vi.fn(() => of({ content: rows, page: 1, size: 10, totalElements: rows.length, totalPages: 1 })),
    unlock: vi.fn((id: number) => of(user(id))),
  };
  const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: UsersService, useValue: svc }, { provide: ToastService, useValue: toast }] });
  const f = TestBed.createComponent(UsersListComponent);
  f.detectChanges();
  return { f, cmp: f.componentInstance as any, svc, toast, el: f.nativeElement as HTMLElement };
}

describe('Users list: locked accounts', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows a Locked badge and an Unlock button only for a locked user', () => {
    const { el } = setup([user(1, { locked: true }), user(2)]);
    const rows = Array.from(el.querySelectorAll('tr.mat-mdc-row'));
    expect(rows[0]?.textContent).toContain('Locked');
    expect(rows[0]?.querySelector('button[aria-label="Unlock sign-in"]')).not.toBeNull();
    expect(rows[1]?.textContent).not.toContain('Locked');
    expect(rows[1]?.querySelector('button[aria-label="Unlock sign-in"]')).toBeNull();
  });

  it('unlocking calls the server, says so, and reloads the list', () => {
    const { cmp, svc, toast } = setup([user(1, { locked: true })]);
    const loads = svc['list'].mock.calls.length;
    cmp.unlock(cmp.rows ? cmp.rows()[0] : user(1, { locked: true }));
    expect(svc['unlock']).toHaveBeenCalledWith(1);
    expect(toast.success).toHaveBeenCalledWith('User 1 can sign in again');
    expect(svc['list'].mock.calls.length).toBe(loads + 1);
  });
});
