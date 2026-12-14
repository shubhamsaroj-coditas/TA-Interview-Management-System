import { HttpErrorResponse, type HttpInterceptorFn, type HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { catchError, finalize, switchMap, throwError } from 'rxjs';
import { API_BASE, type ApiError } from '../models/api';
import { AuthService } from '../services/auth.service';
import { LoadingService } from '../services/loading.service';
import { SessionService } from '../services/session.service';
import { ToastService } from '../services/toast.service';
import { SKIP_ERROR_TOAST, SKIP_LOADING } from './tokens';

const isApiCall = (url: string) => url.startsWith(API_BASE + '/') || url === API_BASE;
const isAuthEndpoint = (url: string) => url.startsWith(`${API_BASE}/auth/login`) || url.startsWith(`${API_BASE}/auth/refresh`);

const withToken = <T>(req: HttpRequest<T>, token: string | null) =>
  token && isApiCall(req.url) ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

/** Adds the bearer token to API calls only, never to third-party URLs. */
export const authInterceptor: HttpInterceptorFn = (req, next) => next(withToken(req, inject(SessionService).token()));

export const loadingInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.context.get(SKIP_LOADING)) return next(req);
  const loading = inject(LoadingService);
  loading.start();
  return next(req).pipe(finalize(() => loading.stop()));
};

export function messageFor(error: HttpErrorResponse): string {
  if (error.status === 0) return 'Cannot reach the server. Check your connection and try again.';
  const body = error.error as Partial<ApiError> | null;
  if (body?.details?.length) return body.details.map((d) => d.message).join(' ');
  if (body?.message) return body.message;
  return 'Something went wrong. Please try again.';
}

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const session = inject(SessionService);
  const router = inject(Router);
  const toast = inject(ToastService);
  const auth = inject(AuthService);
  const dialogs = inject(MatDialog);

  const endSession = () => {
    if (!session.isAuthenticated()) return; // several parallel 401s end the session once
    dialogs.closeAll(); // an open form must not stay on top of the sign-in page
    session.clear();
    void router.navigate(['/login'], { queryParams: { reason: 'expired' } });
    toast.info('Your session has ended. Please sign in again.');
  };

  /** Shows the error once (unless the caller handles it inline) and passes it on. */
  const report = (req: HttpRequest<unknown>, error: unknown) => {
    if (error instanceof HttpErrorResponse && isApiCall(req.url) && !req.context.get(SKIP_ERROR_TOAST) && error.status !== 401) {
      toast.error(messageFor(error));
    }
    return throwError(() => error);
  };

  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || !isApiCall(req.url)) return throwError(() => error);

      // Access token expired: try once to get a new one, then repeat the request.
      if (error.status === 401 && session.isAuthenticated() && !isAuthEndpoint(req.url)) {
        return auth.refresh().pipe(
          catchError((refreshError: unknown) => {
            // Only a refusal ends the session. A network blip or a server error leaves the refresh token usable.
            const refused = !(refreshError instanceof HttpErrorResponse) || refreshError.status === 401 || refreshError.status === 403;
            if (refused) endSession();
            else toast.error(messageFor(refreshError));
            return throwError(() => refreshError);
          }),
          // The repeated request gets the same error handling as the first one.
          switchMap((token) => next(withToken(req, token)).pipe(catchError((e: unknown) => report(req, e)))),
        );
      }
      return report(req, error);
    }),
  );
};
