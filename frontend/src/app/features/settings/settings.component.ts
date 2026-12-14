import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import type { ApiError } from '../../core/models/api';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { ToastService } from '../../core/services/toast.service';
import { LocalDateTimePipe } from '../../shared/local-datetime.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { SettingsService, type SettingField, type SettingItem, type SettingsChange } from './settings.service';

/**
 * Every timezone the browser lists, plus UTC and Asia/Kolkata (browsers list India as Asia/Calcutta), plus the saved value
 * so it is always selectable. The server accepts any valid IANA region name.
 */
export const timezoneNames = (current?: string): string[] => {
  const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  return [...new Set(['UTC', 'Asia/Kolkata', ...supported, ...(current ? [current] : [])])].sort();
};

/** Admin-only screen for the four application settings. Changes need a confirmation, take effect immediately and are audited by the server. */
@Component({
  selector: 'app-settings',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggleModule, MatButtonModule, PageHeaderComponent, LocalDateTimePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class SettingsComponent implements OnInit {
  private readonly service = inject(SettingsService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly app = inject(AppSettingsService);

  protected readonly timezones = signal<string[]>(timezoneNames());
  protected readonly items = signal<SettingItem[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loadFailed = signal(false);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly info = computed(() => Object.fromEntries(this.items().map((i) => [i.field, i])) as Record<SettingField, SettingItem>);

  protected readonly form = new FormGroup({
    timezone: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    waitingThresholdMinutes: new FormControl<number | null>(null, [Validators.required, Validators.min(1), Validators.max(240), Validators.pattern(/^\d+$/)]),
    receptionCanAddWalkIns: new FormControl(false, { nonNullable: true }),
    noShowGraceMinutes: new FormControl<number | null>(null, [Validators.required, Validators.min(0), Validators.max(480), Validators.pattern(/^\d+$/)]),
  });

  ngOnInit(): void {
    this.reload();
  }

  protected reload(): void {
    this.loadFailed.set(false);
    this.service.list().subscribe({
      next: (items) => {
        this.items.set(items);
        this.fill(items);
        this.loaded.set(true);
      },
      error: () => {
        this.loadFailed.set(true);
        this.loaded.set(true);
      },
    });
  }

  private fill(items: SettingItem[]): void {
    const v = (f: SettingField) => items.find((i) => i.field === f)!.value;
    this.timezones.set(timezoneNames(v('timezone') as string));
    this.form.reset({
      timezone: v('timezone') as string,
      waitingThresholdMinutes: v('waitingThresholdMinutes') as number,
      receptionCanAddWalkIns: v('receptionCanAddWalkIns') as boolean,
      noShowGraceMinutes: v('noShowGraceMinutes') as number,
    });
    this.formError.set(null);
  }

  /** What differs from the saved values. */
  protected changes(): SettingsChange {
    const raw = this.form.getRawValue();
    const out: SettingsChange = {};
    for (const item of this.items()) {
      const now = raw[item.field];
      if (now !== null && now !== item.value) out[item.field] = now;
    }
    return out;
  }

  protected readonly dirty = () => Object.keys(this.changes()).length > 0;

  protected error(name: 'waitingThresholdMinutes' | 'noShowGraceMinutes'): string | null {
    const c = this.form.controls[name];
    if (!c.touched || c.valid) return null;
    const i = this.info()[name];
    if (c.hasError('required')) return 'Enter a number';
    if (c.hasError('min') || c.hasError('max')) return `Enter a value from ${i.min} to ${i.max}`;
    return 'Enter a whole number';
  }

  protected restoreDefaults(): void {
    const d = (f: SettingField) => this.info()[f].default;
    this.form.patchValue({
      timezone: d('timezone') as string,
      waitingThresholdMinutes: d('waitingThresholdMinutes') as number,
      receptionCanAddWalkIns: d('receptionCanAddWalkIns') as boolean,
      noShowGraceMinutes: d('noShowGraceMinutes') as number,
    });
    this.form.markAsDirty();
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || !this.dirty()) return;
    const changes = this.changes();
    const lines = (Object.keys(changes) as SettingField[]).map((f) => `${this.info()[f].label}: ${this.show(f, this.info()[f].value)} → ${this.show(f, changes[f]!)}`);
    const tzNote = changes.timezone ? ' Times and "today" will follow the new timezone for everyone.' : '';
    this.confirm
      .confirm({ title: 'Save these settings?', message: `${lines.join('. ')}.${tzNote} The change applies immediately.`, confirmLabel: 'Save changes' })
      .subscribe((ok) => {
        if (ok) this.apply(changes);
      });
  }

  private apply(changes: SettingsChange): void {
    this.saving.set(true);
    this.formError.set(null);
    this.service.update(changes).subscribe({
      next: ({ settings }) => {
        this.saving.set(false);
        this.items.set(settings);
        this.fill(settings);
        const v = (f: SettingField) => settings.find((s) => s.field === f)!.value;
        this.app.apply({ timezone: v('timezone') as string, waitingThresholdMinutes: v('waitingThresholdMinutes') as number, receptionCanAddWalkIns: v('receptionCanAddWalkIns') as boolean });
        this.toast.success('Settings saved');
      },
      error: (e: unknown) => {
        this.saving.set(false);
        const err = e instanceof HttpErrorResponse ? (e.error as Partial<ApiError> | null) : null;
        this.formError.set(err?.details?.map((d) => d.message).join(' ') || err?.message || 'Could not save the settings.');
      },
    });
  }

  private show(field: SettingField, value: string | number | boolean): string {
    if (typeof value === 'boolean') return value ? 'On' : 'Off';
    return field === 'timezone' ? String(value) : `${value} min`;
  }
}
