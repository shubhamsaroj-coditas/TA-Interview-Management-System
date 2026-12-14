import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { DashboardService, type InterviewDetail } from './dashboard.service';

/** Candidate and interview details. The server decides which fields the signed-in role may see. */
@Component({
  selector: 'app-interview-detail-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressSpinnerModule, StatusBadgeComponent, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ detail()?.candidate?.fullName ?? name }}</h2>
    <mat-dialog-content class="content">
      @if (failed()) {
        <p class="error" role="alert">Could not load the details.</p>
      } @else if (detail(); as d) {
        <section>
          <h3>Candidate</h3>
          <dl>
            <dt>Candidate ID</dt><dd>{{ d.candidate.code }}</dd>
            <dt>Position</dt><dd>{{ d.candidate.position }}</dd>
            <dt>Department</dt><dd>{{ d.candidate.department ?? '—' }}</dd>
            <dt>Experience</dt><dd>{{ d.candidate.totalExperienceYears === null ? '—' : d.candidate.totalExperienceYears + ' years' }}</dd>
            @if (d.candidate.email !== null) { <dt>Email</dt><dd>{{ d.candidate.email }}</dd> }
            @if (d.candidate.mobile !== null) { <dt>Mobile</dt><dd>{{ d.candidate.mobile }}</dd> }
            @if (d.candidate.source !== null) { <dt>Source</dt><dd>{{ d.candidate.source ?? '—' }}</dd> }
          </dl>
        </section>
        <section>
          <h3>Interview</h3>
          <dl>
            <dt>Status</dt><dd><app-status-badge kind="interview" [status]="d.status" /></dd>
            <dt>Round</dt><dd>{{ d.round }}</dd>
            <dt>Scheduled</dt><dd>{{ d.scheduledStart | localDateTime }} @if (d.expectedDurationMin) { <span class="muted">({{ d.expectedDurationMin }} min)</span> }</dd>
            <dt>Mode</dt><dd>{{ d.mode === 'ONLINE' ? 'Online' : d.mode === 'OFFLINE' ? 'Offline' : '—' }}</dd>
            @if (d.mode === 'ONLINE') { <dt>Meeting link</dt><dd>{{ d.meetingLink ?? '—' }}</dd> }
            @if (d.mode === 'OFFLINE') { <dt>Room</dt><dd>{{ d.room ?? '—' }}</dd> }
            <dt>Interviewer</dt><dd>{{ d.interviewerName ?? '—' }}</dd>
            <dt>Panel</dt><dd>{{ d.panelMembers.length ? d.panelMembers.join(', ') : '—' }}</dd>
            @if (d.actualStart) { <dt>Started</dt><dd>{{ d.actualStart | localDateTime: 'time' }}</dd> }
            @if (d.actualEnd) { <dt>Ended</dt><dd>{{ d.actualEnd | localDateTime: 'time' }}</dd> }
            @if (d.notes) { <dt>Notes</dt><dd>{{ d.notes }}</dd> }
            @if (d.cancelReason) { <dt>Cancel reason</dt><dd>{{ d.cancelReason }}</dd> }
          </dl>
        </section>
      } @else {
        <div class="loading"><mat-spinner diameter="32" /></div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button mat-dialog-close>Close</button></mat-dialog-actions>
  `,
  styles: `
    .content { min-width: min(520px, 82vw); }
    section + section { margin-top: 16px; }
    h3 { margin: 0 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--app-muted); }
    dl { display: grid; grid-template-columns: 130px 1fr; gap: 8px 12px; margin: 0; }
    dt { color: var(--app-muted); }
    dd { margin: 0; }
    .muted { color: var(--app-muted); }
    .loading { display: grid; place-items: center; padding: 32px; }
    .error { color: var(--status-danger-fg); }
  `,
})
export class InterviewDetailDialogComponent {
  private readonly data = inject<{ id: number; name: string }>(MAT_DIALOG_DATA);
  protected readonly name = this.data.name;
  protected readonly detail = signal<InterviewDetail | null>(null);
  protected readonly failed = signal(false);

  constructor() {
    inject(DashboardService)
      .detail(this.data.id)
      .subscribe({ next: (d) => this.detail.set(d), error: () => this.failed.set(true) });
  }
}
