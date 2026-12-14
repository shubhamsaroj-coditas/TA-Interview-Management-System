import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatTabsModule } from '@angular/material/tabs';
import { TimezoneService } from '../../core/services/timezone.service';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { dateInZone } from '../tracking/zoned-time';
import { InterviewersService, type DayAvailability, type Interviewer, type InterviewItem } from './interviewers.service';

/** Availability for a chosen day, upcoming interviews (as lead or panel member) and completed history. */
@Component({
  selector: 'app-interviewer-detail-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatTabsModule, MatFormFieldModule, MatInputModule, MatPaginatorModule, StatusBadgeComponent, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>{{ iv.name }} <span class="sub">{{ iv.employeeId }}</span></h2>
    <mat-dialog-content class="content">
      <p class="meta">{{ iv.designation || 'No designation' }}{{ iv.department ? ' · ' + iv.department : '' }}{{ iv.status === 'INACTIVE' ? ' · Inactive' : '' }}</p>
      <mat-tab-group animationDuration="0ms" (selectedIndexChange)="onTab($event)">
        <mat-tab label="Availability">
          <div class="pane">
            <mat-form-field appearance="outline" class="date">
              <mat-label>Date</mat-label>
              <input matInput type="date" [formControl]="day" />
            </mat-form-field>
            @if (availability(); as a) {
              <h4>Booked</h4>
              @if (a.busy.length === 0) { <p class="muted">Nothing booked.</p> }
              @for (b of a.busy; track b.interviewId) {
                <div class="slot busy">{{ b.start | localDateTime: 'time' }} to {{ b.end | localDateTime: 'time' }}: {{ b.round }} with {{ b.candidateName }}</div>
              }
              <h4>Free (working hours)</h4>
              @if (a.free.length === 0) { <p class="muted">No free time.</p> }
              @for (f of a.free; track f.start) {
                <div class="slot free">{{ f.start | localDateTime: 'time' }} to {{ f.end | localDateTime: 'time' }}</div>
              }
            } @else if (availabilityFailed()) {
              <p class="error" role="alert">Could not load availability.</p>
            }
          </div>
        </mat-tab>
        <mat-tab label="Upcoming">
          <div class="pane">
            @if (upcoming(); as list) {
              @if (list.length === 0) { <p class="muted">No upcoming interviews.</p> }
              @for (i of list; track i.id) {
                <div class="item"><strong>{{ i.start | localDateTime }}</strong> {{ i.round }} with {{ i.candidateName }}
                  <span class="role">{{ i.role === 'LEAD' ? 'Lead' : 'Panel' }}</span></div>
              }
              <mat-paginator [length]="upcomingTotal()" [pageSize]="5" [pageIndex]="upcomingPage()" (page)="loadUpcoming($event.pageIndex)" hidePageSize />
            }
          </div>
        </mat-tab>
        <mat-tab label="History">
          <div class="pane">
            @if (history(); as list) {
              @if (list.length === 0) { <p class="muted">No completed interviews yet.</p> }
              @for (i of list; track i.id) {
                <div class="item"><strong>{{ i.start | localDateTime }}</strong> {{ i.round }} with {{ i.candidateName }}
                  <span class="role">{{ i.role === 'LEAD' ? 'Lead' : 'Panel' }}</span> <app-status-badge kind="interview" [status]="i.status" /></div>
              }
              <mat-paginator [length]="historyTotal()" [pageSize]="5" [pageIndex]="historyPage()" (page)="loadHistory($event.pageIndex)" hidePageSize />
            }
          </div>
        </mat-tab>
      </mat-tab-group>
    </mat-dialog-content>
    <mat-dialog-actions align="end"><button mat-button mat-dialog-close>Close</button></mat-dialog-actions>
  `,
  styles: `
    .content { min-width: min(620px, 86vw); }
    .sub { font-size: 13px; font-weight: 500; color: var(--app-muted); margin-left: 8px; }
    .meta, .muted { color: var(--app-muted); font-size: 14px; }
    .meta { margin: 0 0 8px; }
    .pane { padding: 16px 0 4px; }
    .date { width: 190px; }
    h4 { margin: 8px 0 6px; font-size: 14px; }
    .slot { padding: 8px 12px; border-radius: 10px; margin-bottom: 6px; font-size: 14px; }
    .busy { background: var(--status-warning-bg); color: var(--status-warning-fg); }
    .free { background: var(--status-success-bg); color: var(--status-success-fg); }
    .item { padding: 8px 0; border-bottom: 1px solid var(--app-border); font-size: 14px; }
    .role { background: var(--status-info-bg); color: var(--status-info-fg); border-radius: 999px; padding: 1px 8px; font-size: 12px; margin: 0 6px; }
    .error { color: var(--status-danger-fg); }
  `,
})
export class InterviewerDetailDialogComponent {
  protected readonly iv = inject<Interviewer>(MAT_DIALOG_DATA);
  private readonly service = inject(InterviewersService);
  private readonly tz = inject(TimezoneService);

  protected readonly day = new FormControl(dateInZone(new Date().toISOString(), this.tz.timezone()), { nonNullable: true });
  protected readonly availability = signal<DayAvailability | null>(null);
  protected readonly availabilityFailed = signal(false);
  protected readonly upcoming = signal<InterviewItem[] | null>(null);
  protected readonly upcomingTotal = signal(0);
  protected readonly upcomingPage = signal(0);
  protected readonly history = signal<InterviewItem[] | null>(null);
  protected readonly historyTotal = signal(0);
  protected readonly historyPage = signal(0);

  constructor() {
    this.loadAvailability();
    this.day.valueChanges.subscribe(() => this.loadAvailability());
  }

  protected onTab(i: number): void {
    if (i === 1 && !this.upcoming()) this.loadUpcoming(0);
    if (i === 2 && !this.history()) this.loadHistory(0);
  }

  private loadAvailability(): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.day.value)) return;
    this.availabilityFailed.set(false);
    this.service.availability(this.iv.id, this.day.value).subscribe({ next: (a) => this.availability.set(a), error: () => this.availabilityFailed.set(true) });
  }

  protected loadUpcoming(page: number): void {
    this.upcomingPage.set(page);
    this.service.interviews(this.iv.id, 'upcoming', page + 1, 5).subscribe((p) => {
      this.upcoming.set(p.content);
      this.upcomingTotal.set(p.totalElements);
    });
  }

  protected loadHistory(page: number): void {
    this.historyPage.set(page);
    this.service.interviews(this.iv.id, 'completed', page + 1, 5).subscribe((p) => {
      this.history.set(p.content);
      this.historyTotal.set(p.totalElements);
    });
  }
}
