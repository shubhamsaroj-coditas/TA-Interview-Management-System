import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators, type AbstractControl, type ValidationErrors } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, debounceTime, distinctUntilChanged, merge, of, startWith, switchMap } from 'rxjs';
import type { ApiError } from '../../core/models/api';
import { TimezoneService } from '../../core/services/timezone.service';
import { ToastService } from '../../core/services/toast.service';
import { fromZonedInput, toZonedInput } from '../tracking/zoned-time';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { SchedulingService, type Availability, type CandidateOption, type InterviewFull, type Mode, type Person } from './scheduling.service';

export interface InterviewFormData {
  /** Present when rescheduling; absent when scheduling a new interview. */
  interview?: InterviewFull;
  /** Candidate to prefill when scheduling from a walk-in. */
  candidate?: CandidateOption;
}

const notBlank = (c: AbstractControl): ValidationErrors | null => (typeof c.value === 'string' && c.value.length > 0 && !c.value.trim() ? { required: true } : null);

/** Schedules a new interview, or reschedules an existing one (same record, reason required, history kept). */
@Component({
  selector: 'app-interview-form-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatAutocompleteModule, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './interview-form-dialog.component.html',
  styles: `
    .content { display: flex; flex-direction: column; min-width: min(640px, 86vw); }
    mat-form-field { width: 100%; }
    .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0 12px; }
    .prefill { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 4px 16px; background: var(--app-surface-alt, #f4f6fa); border-radius: 10px; padding: 10px 14px; margin: -4px 0 16px; font-size: 13px; }
    .prefill span { color: var(--app-muted); }
    .busy { font-size: 13px; margin: -6px 0 14px; padding: 8px 12px; border-radius: 10px; background: var(--status-warning-bg); color: var(--status-warning-fg); }
    .free { font-size: 13px; margin: -6px 0 14px; color: var(--app-muted); }
    .form-error { background: var(--status-danger-bg); color: var(--status-danger-fg); padding: 10px 14px; border-radius: 10px; margin-bottom: 12px; font-size: 14px; }
  `,
})
export class InterviewFormDialogComponent implements OnInit {
  protected readonly data = inject<InterviewFormData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<InterviewFormDialogComponent, InterviewFull>);
  private readonly service = inject(SchedulingService);
  private readonly toast = inject(ToastService);
  protected readonly tz = inject(TimezoneService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly existing = this.data.interview;
  protected readonly isReschedule = !!this.existing;
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly interviewers = signal<Person[]>([]);
  protected readonly candidates = signal<CandidateOption[]>([]);
  protected readonly availability = signal<Availability | null>(null);

  protected readonly form = new FormGroup({
    candidate: new FormControl<CandidateOption | string>('', { nonNullable: true }),
    round: new FormControl('', { nonNullable: true, validators: [notBlank] }),
    interviewerId: new FormControl<number | null>(null, [Validators.required]),
    panelIds: new FormControl<number[]>([], { nonNullable: true }),
    date: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    time: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    durationMin: new FormControl<number | null>(60, [Validators.required, Validators.min(5), Validators.max(480)]),
    mode: new FormControl<Mode | ''>('', { nonNullable: true, validators: [Validators.required] }),
    meetingLink: new FormControl('', { nonNullable: true }),
    room: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
    reason: new FormControl('', { nonNullable: true }),
  });

  protected readonly selectedCandidate = computed(() => this.picked());
  private readonly picked = signal<CandidateOption | null>(null);

  ngOnInit(): void {
    const c = this.form.controls;
    if (this.existing) {
      const e = this.existing;
      const local = toZonedInput(e.start!, this.tz.timezone());
      c.round.setValue(e.round);
      c.interviewerId.setValue(e.interviewerId);
      c.panelIds.setValue(e.panel.map((p) => p.id));
      c.date.setValue(local.slice(0, 10));
      c.time.setValue(local.slice(11, 16));
      c.durationMin.setValue(e.durationMin);
      c.mode.setValue(e.mode ?? '');
      c.meetingLink.setValue(e.meetingLink ?? '');
      c.room.setValue(e.room ?? '');
      c.reason.setValidators([Validators.required, Validators.minLength(3), notBlank]);
    } else {
      c.candidate.setValidators([(ctl) => (typeof ctl.value === 'object' && ctl.value ? null : { required: true })]);
      if (this.data.candidate) {
        c.candidate.setValue(this.data.candidate);
        this.picked.set(this.data.candidate);
      }
      c.round.addValidators(Validators.required);
    }
    this.syncMode(c.mode.value);
    c.mode.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((m) => this.syncMode(m));

    this.service.interviewers().subscribe((list) => this.interviewers.set(list));
    c.candidate.valueChanges
      .pipe(
        debounceTime(250), distinctUntilChanged(),
        switchMap((v) => (typeof v === 'string' ? this.service.candidates(v.trim()).pipe(catchError(() => of([]))) : of(null))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((list) => list && this.candidates.set(list));
    if (!this.existing) this.service.candidates('').subscribe((list) => this.candidates.set(list));

    // Show the chosen interviewer's bookings for the chosen day, so conflicts are visible before saving.
    merge(c.interviewerId.valueChanges, c.date.valueChanges).pipe(
      startWith(null),
      switchMap(() => {
        const id = c.interviewerId.value;
        const date = c.date.value;
        return id && /^\d{4}-\d{2}-\d{2}$/.test(date) ? this.service.availability(id, date).pipe(catchError(() => of(null))) : of(null);
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((a) => this.availability.set(a));
  }

  /** Meeting link only matters online, room only offline: require the relevant one, clear the other. */
  private syncMode(mode: Mode | ''): void {
    const { meetingLink, room } = this.form.controls;
    meetingLink.setValidators(mode === 'ONLINE' ? [Validators.required, Validators.pattern(/^https?:\/\/\S+$/i)] : []);
    room.setValidators(mode === 'OFFLINE' ? [Validators.required, notBlank] : []);
    meetingLink.updateValueAndValidity({ emitEvent: false });
    room.updateValueAndValidity({ emitEvent: false });
  }

  protected displayCandidate = (v: CandidateOption | string | null): string => (v && typeof v === 'object' ? `${v.fullName} (${v.code})` : (v ?? ''));

  protected pickCandidate(c: CandidateOption): void {
    this.picked.set(c);
  }

  protected panelOptions(): Person[] {
    const lead = this.form.controls.interviewerId.value;
    return this.interviewers().filter((p) => p.id !== lead);
  }

  protected onInterviewerChange(): void {
    // The lead interviewer cannot also be on the panel.
    const { interviewerId, panelIds } = this.form.controls;
    panelIds.setValue(panelIds.value.filter((id) => id !== interviewerId.value));
  }

  protected submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const start = fromZonedInput(`${v.date}T${v.time}`, this.tz.timezone());
    if (!start) {
      this.formError.set('Enter a valid date and time.');
      return;
    }
    const base = {
      interviewerId: v.interviewerId!, panelIds: v.panelIds, start, durationMin: Number(v.durationMin), mode: v.mode as Mode,
      meetingLink: v.mode === 'ONLINE' ? v.meetingLink.trim() : null, room: v.mode === 'OFFLINE' ? v.room.trim() : null,
    };
    this.saving.set(true);
    this.formError.set(null);
    const request = this.existing
      ? this.service.reschedule(this.existing.id, { ...base, reason: v.reason.trim() })
      : this.service.create({ ...base, candidateId: (v.candidate as CandidateOption).id, round: v.round.trim(), notes: v.notes.trim() || null });
    request.subscribe({
      next: (saved) => {
        this.toast.success(this.existing ? 'Interview rescheduled' : 'Interview scheduled');
        this.ref.close(saved);
      },
      error: (e: unknown) => {
        this.saving.set(false);
        this.showServerError(e);
      },
    });
  }

  /** Validation problems appear under their field. Conflicts (409) are long sentences naming people, so they go in the banner. */
  private showServerError(e: unknown): void {
    const body = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
    const details = body?.details ?? [];
    if (e instanceof HttpErrorResponse && e.status === 409) {
      this.formError.set([...new Set(details.map((d) => d.message))].join(' ') || body?.message || 'Scheduling conflict.');
      return;
    }
    const map: Record<string, keyof typeof this.form.controls> = { start: 'date', candidateId: 'candidate', round: 'round', interviewerId: 'interviewerId', panelIds: 'panelIds', durationMin: 'durationMin', mode: 'mode', meetingLink: 'meetingLink', room: 'room', reason: 'reason' };
    const leftover: string[] = [];
    for (const d of details) {
      const control = map[d.field] ? this.form.controls[map[d.field]] : null;
      if (control) control.setErrors({ ...(control.errors ?? {}), server: d.message });
      else leftover.push(d.message);
    }
    if (!details.length) leftover.push(body?.message ?? 'Could not save the interview.');
    this.formError.set(leftover.length ? leftover.join(' ') : null);
  }

  protected serverError(name: keyof typeof this.form.controls): string | null {
    return this.form.controls[name].errors?.['server'] ?? null;
  }
}
