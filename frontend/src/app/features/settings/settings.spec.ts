import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { TimezoneService } from '../../core/services/timezone.service';
import { ToastService } from '../../core/services/toast.service';
import { SettingsComponent, timezoneNames } from './settings.component';
import { SettingsService, type SettingItem } from './settings.service';

const items = (over: Record<string, unknown> = {}): SettingItem[] => [
  { field: 'timezone', label: 'Display timezone', description: 'd', type: 'timezone', value: 'Asia/Kolkata', default: 'Asia/Kolkata', updatedAt: null },
  { field: 'waitingThresholdMinutes', label: 'Waiting-time threshold (minutes)', description: 'd', type: 'integer', min: 1, max: 240, value: 15, default: 15, updatedAt: null },
  { field: 'receptionCanAddWalkIns', label: 'Reception can add walk-ins', description: 'd', type: 'boolean', value: false, default: false, updatedAt: null },
  { field: 'noShowGraceMinutes', label: 'No-show grace period (minutes)', description: 'd', type: 'integer', min: 0, max: 480, value: 30, default: 30, updatedAt: null },
].map((i) => ({ ...i, ...(over[i.field] !== undefined ? { value: over[i.field] } : {}) })) as SettingItem[];

function setup(opts: { confirm?: boolean; update?: unknown; list?: unknown } = {}) {
  const svc: Record<string, any> = {
    list: vi.fn(() => (opts.list as any) ?? of(items())),
    update: vi.fn(() => (opts.update as any) ?? of({ changed: [], settings: items({ waitingThresholdMinutes: 10 }) })),
  };
  const confirm: Record<string, any> = { confirm: vi.fn((_d: unknown) => of(opts.confirm ?? true)) };
  const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({ providers: [{ provide: SettingsService, useValue: svc }, { provide: ConfirmService, useValue: confirm }, { provide: ToastService, useValue: toast }] });
  const f = TestBed.createComponent(SettingsComponent);
  f.detectChanges();
  return { f, cmp: f.componentInstance as any, svc, confirm, toast, el: f.nativeElement as HTMLElement };
}

describe('SettingsComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows the four settings with their current values', () => {
    const { el, cmp } = setup();
    expect(el.textContent).toContain('Display timezone');
    expect(el.textContent).toContain('Reception can add walk-ins');
    expect(cmp.form.getRawValue()).toEqual({ timezone: 'Asia/Kolkata', waitingThresholdMinutes: 15, receptionCanAddWalkIns: false, noShowGraceMinutes: 30 });
    expect(timezoneNames()).toContain('Asia/Kolkata');
    expect(timezoneNames()).toContain('UTC');
  });

  it('Save is disabled until something changes', () => {
    const { f, cmp, el } = setup();
    const save = () => (el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled;
    expect(save()).toBe(true);
    cmp.form.patchValue({ waitingThresholdMinutes: 10 });
    f.detectChanges();
    expect(save()).toBe(false);
  });

  it('SET-05/08: rejects zero, negative, decimal and out-of-range numbers without asking the server', () => {
    const { cmp, svc, confirm } = setup();
    for (const v of [0, -1, 241, 1.5, null]) {
      cmp.form.patchValue({ waitingThresholdMinutes: v });
      cmp.save();
      expect(cmp.error('waitingThresholdMinutes')).toBeTruthy();
    }
    cmp.form.patchValue({ waitingThresholdMinutes: 15, noShowGraceMinutes: -5 });
    cmp.save();
    expect(cmp.error('noShowGraceMinutes')).toMatch(/0 to 480/);
    expect(confirm['confirm']).not.toHaveBeenCalled();
    expect(svc['update']).not.toHaveBeenCalled();
    cmp.form.patchValue({ noShowGraceMinutes: 0 });
    expect(cmp.form.controls.noShowGraceMinutes.valid).toBe(true); // zero grace is allowed
  });

  it('asks for confirmation naming old and new values, and sends only what changed', () => {
    const { cmp, svc, confirm } = setup();
    cmp.form.patchValue({ waitingThresholdMinutes: 10, receptionCanAddWalkIns: true });
    cmp.save();
    const msg = confirm['confirm'].mock.calls[0][0].message as string;
    expect(msg).toContain('15 min → 10 min');
    expect(msg).toContain('Off → On');
    expect(msg).not.toContain('Display timezone');
    expect(svc['update']).toHaveBeenCalledWith({ waitingThresholdMinutes: 10, receptionCanAddWalkIns: true });
  });

  it('warns about the timezone effect in the confirmation', () => {
    const { cmp, confirm } = setup();
    cmp.form.patchValue({ timezone: 'UTC' });
    cmp.save();
    expect(confirm['confirm'].mock.calls[0][0].message).toMatch(/Asia\/Kolkata → UTC.*follow the new timezone/);
  });

  it('cancelling the confirmation sends nothing', () => {
    const { cmp, svc } = setup({ confirm: false });
    cmp.form.patchValue({ waitingThresholdMinutes: 10 });
    cmp.save();
    expect(svc['update']).not.toHaveBeenCalled();
  });

  it('SET-11: after saving, the app-wide timezone and threshold update without a reload', () => {
    const { cmp, toast } = setup({ update: of({ changed: ['timezone'], settings: items({ timezone: 'UTC', waitingThresholdMinutes: 10 }) }) });
    cmp.form.patchValue({ timezone: 'UTC', waitingThresholdMinutes: 10 });
    cmp.save();
    expect(TestBed.inject(TimezoneService).timezone()).toBe('UTC');
    expect(TestBed.inject(AppSettingsService).waitingThresholdMinutes()).toBe(10);
    expect(toast.success).toHaveBeenCalledWith('Settings saved');
    expect(cmp.dirty()).toBe(false);
  });

  it('shows the server’s message when it refuses and keeps the form', () => {
    const e = new HttpErrorResponse({ status: 400, error: { details: [{ field: 'timezone', message: 'Enter a valid timezone such as Asia/Kolkata' }] } });
    const { cmp } = setup({ update: throwError(() => e) });
    cmp.form.patchValue({ timezone: 'UTC' });
    cmp.save();
    expect(cmp.formError()).toMatch(/valid timezone/);
    expect(cmp.saving()).toBe(false);
    expect(cmp.form.value.timezone).toBe('UTC');
  });

  it('Restore defaults fills the form but saves nothing until confirmed', () => {
    const { cmp, svc } = setup({ list: of(items({ waitingThresholdMinutes: 40, noShowGraceMinutes: 5 })) });
    cmp.restoreDefaults();
    expect(cmp.form.value).toMatchObject({ waitingThresholdMinutes: 15, noShowGraceMinutes: 30 });
    expect(svc['update']).not.toHaveBeenCalled();
  });

  it('shows an error with a retry when the settings cannot be loaded', () => {
    const { el } = setup({ list: throwError(() => new Error('x')) });
    expect(el.textContent).toContain('Could not load the settings');
  });
});
