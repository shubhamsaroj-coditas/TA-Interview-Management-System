import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SKIP_ERROR_TOAST } from '../../core/interceptors/tokens';
import { API_BASE, type Page, type PageQuery } from '../../core/models/api';
import type { Role } from '../../core/models/role';

export interface UserDto {
  id: number;
  fullName: string;
  email: string;
  active: boolean;
  roles: Role[];
  lastLoginAt: string | null;
  /** True while sign-in is locked after repeated failed attempts. */
  locked?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserListQuery extends PageQuery {
  q?: string;
  role?: Role | '';
  active?: boolean | '';
}

export interface UserForm {
  fullName: string;
  email: string;
  roles: Role[];
}

export interface CreateUserForm extends UserForm {
  password: string;
  active: boolean;
}

/** The form shows server field errors itself, so the global toast is skipped for create/edit. */
const inline = () => ({ context: new HttpContext().set(SKIP_ERROR_TOAST, true) });

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE}/users`;

  list(query: UserListQuery): Observable<Page<UserDto>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') params = params.set(key, String(value));
    }
    return this.http.get<Page<UserDto>>(this.base, { params });
  }

  create(body: CreateUserForm): Observable<UserDto> {
    return this.http.post<UserDto>(this.base, body, inline());
  }

  update(id: number, body: UserForm): Observable<UserDto> {
    return this.http.put<UserDto>(`${this.base}/${id}`, body, inline());
  }

  setActive(id: number, active: boolean): Observable<UserDto> {
    return this.http.patch<UserDto>(`${this.base}/${id}/status`, { active });
  }

  unlock(id: number): Observable<UserDto> {
    return this.http.post<UserDto>(`${this.base}/${id}/unlock`, {});
  }

  resetPassword(id: number, newPassword: string): Observable<void> {
    return this.http.post<void>(`${this.base}/${id}/reset-password`, { newPassword }, inline());
  }
}
