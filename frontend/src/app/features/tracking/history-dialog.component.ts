import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { HistoryEntry, TrackingService, type TrackingRow } from './tracking.service';

const TIME_FIELDS = new Set(['entryTime', 'exitTime', 'interviewStart', 'interviewEnd']);
const ACTIONS: Record<string, string> = {
  CHECK_IN: 'Checked in', CHECK_OUT: 'Checked out', START_INTERVIEW: 'Interview started', END_INTERVIEW: 'Interview ended',
  MARK_NO_SHOW: 'Marked No Show', AUTO_NO_SHOW: 'Marked No Show automatically', CORRECT_TIME: 'Time corrected', START: 'Interview started', END: 'Interview ended', CANCEL: 'Interview cancelled',
};
const FIELDS: Record<string, string> = { entryTime: 'Entry time', exitTime: 'Exit time', interviewStart: 'Interview start', interviewEnd: 'Interview end' };

/** Who did what and when for one visit, including every correction with its reason. */
@Component({
  selector: 'app-history-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressSpinnerModule, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>History · {{ row.candidateName }}</h2>
    <mat-dialog-content class="content">
      @if (failed()) {
        <p class="error" role="alert">Could not load the history.</p>
      } @else if (entries(); as list) {
        @if (list.length === 0) { <p class="muted">Nothing recorded yet.</p> }
        <ol>
          @for (e of list; track e.id) {
            <li>
              <div class="head"><strong>{{ label(e) }}</strong><span class="muted">{{ e.performedAt | localDateTime }} · {{ e.performedBy ?? 'System' }}</span></div>
              @if (isTime(e)) { <div>{{ e.oldValue | localDateTime }} → {{ e.newValue | localDateTime }}</div> }
              @else if (e.oldValue || e.newValue) { <div class="muted">{{ e.oldValue ?? '—' }} → {{ e.newValue ?? '—' }}</div> }
              @if (e.reason) { <div class="reason">Reason: {{ e.reason }}</div> }
            </li>
          }
        </ol>
      } @else {
        <div class="loading"><mat-spinner diameter="32" /></div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button mat-dialog-close>Close</button></mat-dialog-actions>
  `,
  styles: `
    .content { min-width: min(520px, 82vw); }
    ol { list-style: none; margin: 0; padding: 0; }
    li { padding: 10px 0; border-bottom: 1px solid var(--app-border, #e4e7ec); }
    .head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
    .muted { color: var(--app-muted); font-size: 13px; }
    .reason { margin-top: 2px; font-style: italic; }
    .loading { display: grid; place-items: center; padding: 32px; }
    .error { color: var(--status-danger-fg); }
  `,
})
export class HistoryDialogComponent {
  protected readonly row = inject<TrackingRow>(MAT_DIALOG_DATA);
  protected readonly entries = signal<HistoryEntry[] | null>(null);
  protected readonly failed = signal(false);

  constructor() {
    inject(TrackingService).history(this.row.visitId).subscribe({ next: (l) => this.entries.set(l), error: () => this.failed.set(true) });
  }

  protected label(e: HistoryEntry): string {
    const base = ACTIONS[e.action] ?? e.action;
    return e.action === 'CORRECT_TIME' && e.field ? `${base}: ${FIELDS[e.field] ?? e.field}` : base;
  }
  protected isTime(e: HistoryEntry): boolean {
    return e.action === 'CORRECT_TIME' && !!e.field && TIME_FIELDS.has(e.field);
  }
}
