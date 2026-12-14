import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import type { Role } from '../models/role';
import { SessionService } from '../services/session.service';

/** Blocks signed-out visitors. UI convenience only: the API enforces access independently. */
export const authGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);
  return session.isAuthenticated() ? true : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/** Keeps signed-in users away from the sign-in page. */
export const guestGuard: CanActivateFn = () => {
  const session = inject(SessionService);
  return session.isAuthenticated() ? inject(Router).createUrlTree(['/dashboard']) : true;
};

/** Route data: { roles: ['ADMIN', 'TA'] }. Users without a matching role are sent to /forbidden. */
export const roleGuard: CanActivateFn = (route) => {
  const session = inject(SessionService);
  const router = inject(Router);
  const roles = route.data['roles'] as Role[] | undefined;
  return session.hasAnyRole(roles) ? true : router.createUrlTree(['/forbidden']);
};
