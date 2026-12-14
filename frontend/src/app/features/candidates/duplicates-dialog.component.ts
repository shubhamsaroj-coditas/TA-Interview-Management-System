import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ConfirmService } from '../../core/services/confirm.service';
import { SessionService } from '../../core/services/session.service';
import { ToastService } from '../../core/services/toast.service';
import { CandidatesService, type DuplicatePair } from './candidates.service';

/** Possible duplicates for a person to decide: keep both, or (Admin) merge one record into the other. */
@Component({
  selector: 'app-duplicates-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressSpinnerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Review possible duplicates</h2>
    <mat-dialog-content class="content">
      @if (failed()) {
        <p class="error" role="alert">Could not load the list.</p>
      } @else if (pairs(); as list) {
        @if (list.length === 0) { <p class="muted">No possible duplicates to review.</p> }
        @for (p of list; track p.a.id + '-' + p.b.id) {
          <section class="pair">
            <div class="reasons">{{ p.reasons.join(' · ') }}</div>
            <div class="cols">
              @for (c of [p.a, p.b]; track c.id) {
                <div class="card">
                  <strong>{{ c.fullName }}</strong> <span class="muted">{{ c.code }}</span>
                  <div>{{ c.position }}</div>
                  <div class="muted">{{ c.email }}</div>
                  <div class="muted">{{ c.mobile }}</div>
                </div>
              }
            </div>
            <div class="actions">
              <button mat-stroked-button (click)="keepBoth(p)">Not duplicates, keep both</button>
              @if (isAdmin()) {
                <button mat-stroked-button (click)="merge(p, p.a, p.b)">Merge {{ p.b.code }} into {{ p.a.code }}</button>
                <button mat-stroked-button (click)="merge(p, p.b, p.a)">Merge {{ p.a.code }} into {{ p.b.code }}</button>
              }
            </div>
          </section>
        }
      } @else {
        <div class="loading"><mat-spinner diameter="32" /></div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button [mat-dialog-close]="changed">Close</button></mat-dialog-actions>
  `,
  styles: `
    .content { min-width: min(720px, 86vw); }
    .pair { border: 1px solid var(--app-border, #e4e7ec); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
    .reasons { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--status-warning-fg); margin-bottom: 8px; }
    .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
    .card { background: var(--app-surface-alt, #f4f6fa); border-radius: 10px; padding: 10px 12px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .muted { color: var(--app-muted); font-size: 13px; }
    .card strong + .muted { margin-left: 8px; }
    .loading { display: grid; place-items: center; padding: 32px; }
    .error { color: var(--status-danger-fg); }
  `,
})
export class DuplicatesDialogComponent {
  private readonly service = inject(CandidatesService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionService);

  protected readonly pairs = signal<DuplicatePair[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly isAdmin = computed(() => this.session.hasAnyRole(['ADMIN']));
  protected changed = false;

  constructor() {
    this.load();
  }

  private load(): void {
    this.service.duplicates().subscribe({ next: (p) => this.pairs.set(p), error: () => this.failed.set(true) });
  }

  protected keepBoth(p: DuplicatePair): void {
    this.service.dismissDuplicate(p.a.id, p.b.id).subscribe(() => {
      this.toast.success('Marked as not duplicates');
      this.load();
    });
  }

  protected merge(_p: DuplicatePair, keep: { id: number; code: string; fullName: string }, remove: { id: number; code: string; fullName: string }): void {
    this.confirm
      .confirm({
        title: 'Merge candidates?',
        message: `All interviews and visits of ${remove.code} move to ${keep.code} (${keep.fullName}), and ${remove.code} is deleted. This cannot be undone.`,
        confirmLabel: 'Merge',
        destructive: true,
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.service.merge(keep.id, remove.id).subscribe(() => {
          this.changed = true;
          this.toast.success('Candidates merged');
          this.load();
        });
      });
  }
}
