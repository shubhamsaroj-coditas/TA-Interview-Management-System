import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { SessionService } from '../../core/services/session.service';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { CancelInterviewDialogComponent } from '../dashboard/cancel-interview-dialog.component';
import type { ScheduleRow } from '../dashboard/dashboard.service';
import { InterviewFormDialogComponent } from './interview-form-dialog.component';
import { SchedulingService, type InterviewFull } from './scheduling.service';

/** Interview details with its reschedule history, plus Reschedule and Cancel for Admin and TA. Closes with true if anything changed. */
@Component({
  selector: 'app-manage-interview-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressSpinnerModule, LocalDateTimePipe, StatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ detail()?.candidateName ?? 'Interview' }}</h2>
    <mat-dialog-content class="content">
      @if (failed()) {
        <p class="error" role="alert">Could not load the interview.</p>
      } @else if (detail(); as d) {
        <dl>
          <dt>Candidate ID</dt><dd>{{ d.candidateCode }}</dd>
          <dt>Position</dt><dd>{{ d.position }}</dd>
          <dt>Status</dt><dd><app-status-badge kind="interview" [status]="d.status" /></dd>
          <dt>Round</dt><dd>{{ d.round }}</dd>
          <dt>When</dt><dd>{{ d.start | localDateTime }} – {{ d.end | localDateTime: 'time' }} @if (d.durationMin) { <span class="muted">({{ d.durationMin }} min)</span> }</dd>
          <dt>Interviewer</dt><dd>{{ d.interviewerName ?? '—' }}</dd>
          <dt>Panel</dt><dd>{{ names(d) }}</dd>
          <dt>Mode</dt><dd>{{ d.mode === 'ONLINE' ? 'Online' : d.mode === 'OFFLINE' ? 'Offline' : '—' }}</dd>
          @if (d.mode === 'ONLINE') { <dt>Meeting link</dt><dd>{{ d.meetingLink ?? '—' }}</dd> }
          @if (d.mode === 'OFFLINE') { <dt>Room</dt><dd>{{ d.room ?? '—' }}</dd> }
          @if (d.notes) { <dt>Notes</dt><dd>{{ d.notes }}</dd> }
          @if (d.cancelReason) { <dt>Cancel reason</dt><dd>{{ d.cancelReason }}</dd> }
        </dl>
        <h3>Reschedule history</h3>
        @if (d.history.length === 0) {
          <p class="muted">Never rescheduled.</p>
        } @else {
          <ol>
            @for (h of d.history; track h.id) {
              <li>
                <div>{{ h.oldStart | localDateTime }} → <strong>{{ h.newStart | localDateTime }}</strong>
                  @if (h.oldInterviewer !== h.newInterviewer) { <span class="muted"> · {{ h.oldInterviewer ?? '—' }} → {{ h.newInterviewer ?? '—' }}</span> }
                </div>
                <div class="muted">{{ h.reason }} · {{ h.changedBy ?? 'System' }}, {{ h.changedAt | localDateTime }}</div>
              </li>
            }
          </ol>
        }
      } @else {
        <div class="loading"><mat-spinner diameter="32" /></div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button (click)="close()">Close</button>
      @if (canManage() && detail()?.status === 'SCHEDULED') {
        <button mat-stroked-button (click)="cancel()">Cancel interview</button>
        <button mat-flat-button (click)="reschedule()">Reschedule</button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    .content { min-width: min(540px, 82vw); }
    dl { display: grid; grid-template-columns: 120px 1fr; gap: 8px 12px; margin: 0 0 16px; }
    dt { color: var(--app-muted); }
    dd { margin: 0; }
    h3 { margin: 0 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--app-muted); }
    ol { list-style: none; margin: 0; padding: 0; }
    li { padding: 8px 0; border-bottom: 1px solid var(--app-border, #e4e7ec); }
    .muted { color: var(--app-muted); font-size: 13px; }
    .loading { display: grid; place-items: center; padding: 32px; }
    .error { color: var(--status-danger-fg); }
  `,
})
export class ManageInterviewDialogComponent {
  private readonly id = inject<{ id: number }>(MAT_DIALOG_DATA).id;
  private readonly ref = inject(MatDialogRef<ManageInterviewDialogComponent, boolean>);
  private readonly dialog = inject(MatDialog);
  private readonly service = inject(SchedulingService);
  private readonly session = inject(SessionService);
  protected readonly canManage = computed(() => this.session.hasAnyRole(['ADMIN', 'TA']));

  protected readonly detail = signal<InterviewFull | null>(null);
  protected readonly failed = signal(false);
  private changed = false;

  constructor() {
    this.load();
  }

  private load(): void {
    this.service.get(this.id).subscribe({ next: (d) => this.detail.set(d), error: () => this.failed.set(true) });
  }

  protected names(d: InterviewFull): string {
    return d.panel.length ? d.panel.map((p) => p.name).join(', ') : '—';
  }

  protected reschedule(): void {
    this.dialog.open(InterviewFormDialogComponent, { data: { interview: this.detail()! }, maxWidth: '95vw' }).afterClosed().subscribe((saved) => {
      if (saved) {
        this.changed = true;
        this.detail.set(saved);
      }
    });
  }

  protected cancel(): void {
    const d = this.detail()!;
    const row = { id: d.id, candidateName: d.candidateName, round: d.round } as ScheduleRow;
    this.dialog.open(CancelInterviewDialogComponent, { data: row, maxWidth: '95vw' }).afterClosed().subscribe((done) => {
      if (done) {
        this.changed = true;
        this.load();
      }
    });
  }

  protected close(): void {
    this.ref.close(this.changed);
  }
}
