import { HttpContextToken } from '@angular/common/http';

/** Set to true on a request whose component handles its own error display (for example form field errors). */
export const SKIP_ERROR_TOAST = new HttpContextToken<boolean>(() => false);
/** Set to true to keep a background request (polling) from flashing the global progress bar. */
export const SKIP_LOADING = new HttpContextToken<boolean>(() => false);
