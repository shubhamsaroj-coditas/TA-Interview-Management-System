import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { ApiError } from '../../core/models/api';
import { SessionService } from '../../core/services/session.service';
import { ToastService } from '../../core/services/toast.service';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { FeedbackService, RATING_LABELS, type RoundFeedback } from '../feedback/feedback.service';
import { CandidateFormDialogComponent } from './candidate-form-dialog.component';
import { CandidatesService, RESUME_EXTENSIONS, RESUME_MAX_BYTES, type Candidate, type HistoryRow } from './candidates.service';

/**
 * Candidate profile: the details the signed-in role may see, interview history, and the resume.
 * Fields the server does not send (for example contact details for interviewers) are simply not shown.
 */
@Component({
  selector: 'app-candidate-profile-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, StatusBadgeComponent, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (candidate(); as c) {
      <h2 mat-dialog-title>{{ c.fullName }} <span class="code">{{ c.code }}</span></h2>
      <mat-dialog-content class="content">
        @if (c.possibleDuplicates?.length) {
          <div class="warn" role="alert">
            <mat-icon>warning</mat-icon>
            <div>
              <strong>Possible duplicate{{ c.possibleDuplicates!.length > 1 ? 's' : '' }}</strong>
              @for (d of c.possibleDuplicates; track d.id) {
                <div>{{ d.fullName }} ({{ d.code }}): {{ d.reasons.join(', ') }}</div>
              }
              <div class="muted">Use "Review duplicates" on the candidate list to decide.</div>
            </div>
          </div>
        }
        <dl class="details">
          <dt>Position</dt><dd>{{ c.position }}</dd>
          @if (c.department !== undefined) { <dt>Department</dt><dd>{{ c.department || '-' }}</dd> }
          @if (c.totalExperienceYears !== undefined) { <dt>Experience</dt><dd>{{ c.totalExperienceYears === null ? '-' : c.totalExperienceYears + ' years' }}</dd> }
          @if (c.email !== undefined) { <dt>Email</dt><dd>{{ c.email }}</dd> }
          @if (c.mobile !== undefined) { <dt>Mobile</dt><dd>{{ c.mobile }}</dd> }
          @if (c.source !== undefined) { <dt>Source</dt><dd>{{ c.source || '-' }}</dd> }
          @if (c.createdAt) { <dt>Added</dt><dd>{{ c.createdAt | localDateTime }} by {{ c.createdBy || 'system' }}</dd> }
        </dl>

        @if (c.resume !== undefined) {
          <h3>Resume</h3>
          <div class="resume">
            @if (c.resume) {
              <mat-icon>description</mat-icon>
              <span class="name">{{ c.resume.name }}</span>
              <span class="muted">{{ size(c.resume.sizeBytes) }}</span>
              <button mat-stroked-button (click)="download()" [disabled]="busy()"><mat-icon>download</mat-icon> Download</button>
            } @else {
              <span class="muted">No resume uploaded.</span>
            }
            @if (canManage) {
              <button mat-stroked-button (click)="picker.click()" [disabled]="busy()"><mat-icon>upload</mat-icon> {{ c.resume ? 'Replace' : 'Upload' }}</button>
              <input #picker type="file" hidden [accept]="accept" (change)="upload($event)" />
            }
          </div>
          @if (resumeError()) { <div class="error" role="alert">{{ resumeError() }}</div> }
          @if (canManage) { <div class="muted">PDF, DOC or DOCX, up to {{ maxMb }} MB.</div> }
        }

        @if (history(); as rows) {
          <h3>Interview history</h3>
          @if (rows.length === 0) {
            <p class="muted">No interviews yet.</p>
          } @else {
            <div class="table-scroll">
              <table class="history">
                <thead><tr><th>Round</th><th>Scheduled</th><th>Interviewer</th><th>Status</th></tr></thead>
                <tbody>
                  @for (h of rows; track h.id) {
                    <tr><td>{{ h.round }}</td><td>{{ h.start | localDateTime }}</td><td>{{ h.interviewerName || '-' }}</td><td><app-status-badge kind="interview" [status]="h.status" /></td></tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }

        @if (canManage && rounds(); as groups) {
          <h3>Interview feedback</h3>
          @if (groups.length === 0) {
            <p class="muted">No feedback submitted yet.</p>
          }
          @for (g of groups; track g.interviewId) {
            <div class="round">
              <div class="round-head"><strong>{{ g.round }}</strong> <span class="muted">{{ g.interviewStart | localDateTime }} � average overall {{ g.averageOverall }} / 5</span></div>
              @for (f of g.feedback; track f.id) {
                <div class="fb">
                  <div>{{ f.interviewerName }} <app-status-badge kind="recommendation" [status]="f.recommendation" />
                    <span class="muted">Tech {{ f.technicalRating }} � Comm {{ f.communicationRating }} � Problem-solving {{ f.problemSolvingRating }} � Overall {{ f.overallRating }} ({{ label(f.overallRating) }})</span></div>
                  @if (f.comments) { <div class="note">{{ f.comments }}</div> }
                  <div class="muted">Submitted {{ f.submittedAt | localDateTime }}</div>
                </div>
              }
            </div>
          }
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        @if (canManage) { <button mat-stroked-button (click)="edit()"><mat-icon>edit</mat-icon> Edit</button> }
        <button mat-button [mat-dialog-close]="changed">Close</button>
      </mat-dialog-actions>
    } @else if (failed()) {
      <h2 mat-dialog-title>Candidate</h2>
      <mat-dialog-content><p class="error" role="alert">This candidate could not be loaded.</p></mat-dialog-content>
      <mat-dialog-actions align="end"><button mat-button mat-dialog-close>Close</button></mat-dialog-actions>
    } @else {
      <mat-dialog-content class="loading"><mat-spinner diameter="32" /></mat-dialog-content>
    }
  `,
  styles: `
    .content { min-width: min(640px, 86vw); }
    .code { font-size: 13px; font-weight: 500; color: var(--app-muted); margin-left: 8px; }
    .details { display: grid; grid-template-columns: 130px 1fr; gap: 6px 12px; margin: 0 0 8px; }
    dt { color: var(--app-muted); } dd { margin: 0; overflow-wrap: anywhere; }
    h3 { font-size: 15px; margin: 18px 0 8px; }
    .resume { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
    .name { font-weight: 500; overflow-wrap: anywhere; }
    .muted { color: var(--app-muted); font-size: 13px; }
    .error { color: var(--status-danger-fg); margin-top: 6px; }
    .warn { display: flex; gap: 10px; background: var(--status-warning-bg); color: var(--status-warning-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 14px; font-size: 14px; }
    .table-scroll { overflow-x: auto; }
    .history { width: 100%; border-collapse: collapse; font-size: 14px; }
    .history th { text-align: left; color: var(--app-muted); font-weight: 500; padding: 6px 10px 6px 0; border-bottom: 1px solid var(--app-border); }
    .history td { padding: 8px 10px 8px 0; border-bottom: 1px solid var(--app-border); }
    .round { border: 1px solid var(--app-border); border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; }
    .round-head { margin-bottom: 6px; }
    .fb { padding: 6px 0; border-top: 1px solid var(--app-border); font-size: 14px; }
    .fb .muted { margin-left: 8px; }
    .note { white-space: pre-wrap; margin: 4px 0; overflow-wrap: anywhere; }
    .loading { display: grid; place-items: center; min-width: 280px; padding: 40px; }
  `,
})
export class CandidateProfileDialogComponent {
  private readonly data = inject<{ id: number }>(MAT_DIALOG_DATA);
  private readonly service = inject(CandidatesService);
  private readonly dialog = inject(MatDialog);
  private readonly ref = inject(MatDialogRef<CandidateProfileDialogComponent, boolean>);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionService);
  private readonly feedback = inject(FeedbackService);

  protected readonly canManage = this.session.hasAnyRole(['ADMIN', 'TA']);
  protected readonly accept = RESUME_EXTENSIONS.join(',');
  protected readonly maxMb = RESUME_MAX_BYTES / 1024 / 1024;
  protected readonly candidate = signal<Candidate | null>(null);
  protected readonly history = signal<HistoryRow[] | null>(null);
  protected readonly rounds = signal<RoundFeedback[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly busy = signal(false);
  protected readonly resumeError = signal<string | null>(null);
  protected changed = false;
  protected readonly hasHistory = computed(() => this.session.hasAnyRole(['ADMIN', 'TA', 'INTERVIEWER']));

  constructor() {
    this.load();
  }

  private load(): void {
    this.service.get(this.data.id).subscribe({ next: (c) => this.candidate.set(c), error: () => this.failed.set(true) });
    if (this.canManage) this.feedback.forCandidate(this.data.id).subscribe({ next: (r) => this.rounds.set(r), error: () => this.rounds.set([]) });
    if (this.hasHistory()) this.service.history(this.data.id).subscribe({ next: (h) => this.history.set(h), error: () => this.history.set([]) });
  }

  protected label(n: number): string {
    return RATING_LABELS[n - 1] ?? '';
  }

  protected size(bytes: number | null): string {
    if (bytes === null) return '';
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  protected edit(): void {
    const c = this.candidate();
    if (!c) return;
    this.dialog.open(CandidateFormDialogComponent, { data: c, maxWidth: '95vw' }).afterClosed().subscribe((saved?: Candidate) => {
      if (!saved) return;
      this.changed = true;
      this.load();
    });
  }

  protected upload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.resumeError.set(null);
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!RESUME_EXTENSIONS.includes(ext)) return void this.resumeError.set('Only PDF, DOC and DOCX files are accepted.');
    if (file.size > RESUME_MAX_BYTES) return void this.resumeError.set(`The file is larger than ${this.maxMb} MB.`);
    this.busy.set(true);
    this.service.uploadResume(this.data.id, file).subscribe({
      next: () => {
        this.busy.set(false);
        this.changed = true;
        this.toast.success('Resume uploaded');
        this.load();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        const body = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        this.resumeError.set(body?.details?.[0]?.message ?? (e instanceof HttpErrorResponse && e.status === 413 ? `The file is larger than ${this.maxMb} MB.` : body?.message ?? 'Upload failed.'));
      },
    });
  }

  protected download(): void {
    const c = this.candidate();
    if (!c?.resume) return;
    this.busy.set(true);
    this.service.downloadResume(c.id).subscribe({
      next: (blob) => {
        this.busy.set(false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = c.resume!.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: () => this.busy.set(false),
    });
  }
}
