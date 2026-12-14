import { EMPTY, MonoTypeOperatorFunction, Observable, Subject, finalize, takeUntil } from 'rxjs';

/**
 * Makes sure only the newest load of a list is shown. A new user-triggered load cancels the one in flight, so a slow
 * earlier response can never replace newer results. A silent background refresh is skipped while a user load is running
 * and is itself cancelled when one starts.
 */
export class LatestOnly {
  private readonly cancel$ = new Subject<void>();
  private seq = 0;
  private userBusy = false;

  run<T>(source: Observable<T>, silent = false): Observable<T> {
    if (silent && this.userBusy) return EMPTY;
    const id = silent ? this.seq : ++this.seq;
    if (!silent) {
      this.cancel$.next();
      this.userBusy = true;
    }
    return source.pipe(
      takeUntil(this.cancel$),
      finalize(() => {
        if (!silent && id === this.seq) this.userBusy = false;
      }),
    );
  }

  /** For use in a pipe: `service.list(...).pipe(this.latest.only(silent)).subscribe(...)`. */
  only<T>(silent = false): MonoTypeOperatorFunction<T> {
    return (source) => this.run(source, silent);
  }
}
