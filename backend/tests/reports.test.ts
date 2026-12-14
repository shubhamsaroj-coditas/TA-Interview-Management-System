import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';

/**
 * Fixed data (timezone Asia/Kolkata, UTC+5:30) so every expected number below is worked out by hand.
 * Tue 10 Mar 2026: C1 and C2 Engineering, C3 HR completed; C4 HR no-show.
 * Wed 11 Mar: C5 walk-in (Engineering), cancelled interview. Thu 12 Mar: C6 with a tricky name.
 */
let db: Db;
let app: Express;
let admin: { Authorization: string };
let ta: { Authorization: string };
let eng: number, hr: number, iv1: number, iv2: number;

const login = async (email: string, password: string) => ({ Authorization: `Bearer ${(await request(app).post('/api/auth/login').send({ email, password })).body.accessToken}` });
let n = 0;
const cand = (name: string, dept: number) => Number(db.prepare(`INSERT INTO candidates (candidate_code, full_name, email, mobile, mobile_normalized, position, department_id) VALUES (?,?,?,?,?,?,?)`).run(`CAN-T-${++n}`, name, `c${n}@t.local`, `900000000${n}`, `900000000${n}`, 'Dev', dept).lastInsertRowid);
const interview = (c: number, round: string, iv: number, start: string, status: string, aStart: string | null = null, aEnd: string | null = null, walkIn = 0) =>
  db.prepare(`INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, mode, status, actual_start, actual_end, is_walk_in) VALUES (?,?,?,?,60,?, 'OFFLINE', ?,?,?,?)`).run(c, round, iv, start, start, status, aStart, aEnd, walkIn);
const visit = (c: number, date: string, entry: string | null, exit: string | null, status: string, walkIn = 0) =>
  db.prepare('INSERT INTO candidate_attendance (candidate_id, visit_date, entry_time, exit_time, visit_status, is_walk_in) VALUES (?,?,?,?,?,?)').run(c, date, entry, exit, status, walkIn);
const get = (path: string, who = admin) => request(app).get(`/api/reports/${path}`).set(who);

beforeAll(async () => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: 'Demo#Pass123' }));
  app = createApp({ db });
  // Remove the clock-dependent demo interviews/visits so the numbers are ours alone.
  db.exec('DELETE FROM interview_feedback; DELETE FROM interview_panel_members; DELETE FROM interview_schedule_history; DELETE FROM interviews; DELETE FROM candidate_attendance;');
  admin = await login('admin@ta-ims.local', 'Admin#Test1');
  ta = await login('ta@ta-ims.local', 'Demo#Pass123');
  eng = (db.prepare("SELECT id FROM departments WHERE name = 'Engineering'").get() as any).id;
  hr = (db.prepare("SELECT id FROM departments WHERE name = 'Human Resources'").get() as any)?.id ?? Number(db.prepare("INSERT INTO departments (name) VALUES ('Human Resources')").run().lastInsertRowid);
  iv1 = (db.prepare("SELECT id FROM interviewers WHERE name = 'Anita Rao'").get() as any).id;
  iv2 = (db.prepare("SELECT id FROM interviewers WHERE name = 'Vikram Singh'").get() as any).id;
  db.exec('DELETE FROM candidates');
  const c1 = cand('Cand One', eng), c2 = cand('Cand Two', eng), c3 = cand('Cand Three', hr), c4 = cand('Cand Four', hr), c5 = cand('Cand Five', eng);
  const c6 = cand('O\'Neil, "Bob"', eng);
  const d1 = '2026-03-10';
  interview(c1, 'Technical', iv1, '2026-03-10T04:30:00.000Z', 'COMPLETED', '2026-03-10T04:40:00.000Z', '2026-03-10T05:40:00.000Z');
  interview(c2, 'Technical', iv1, '2026-03-10T06:30:00.000Z', 'COMPLETED', '2026-03-10T06:50:00.000Z', '2026-03-10T07:20:00.000Z');
  interview(c3, 'HR', iv2, '2026-03-10T07:30:00.000Z', 'COMPLETED', '2026-03-10T08:00:00.000Z', null); // no end: excluded from duration
  interview(c4, 'HR', iv2, '2026-03-10T09:00:00.000Z', 'NO_SHOW');
  interview(c5, 'Technical', iv1, '2026-03-11T05:00:00.000Z', 'CANCELLED', null, null, 1);
  interview(c6, 'Technical', iv1, '2026-03-12T05:00:00.000Z', 'SCHEDULED');
  visit(c1, d1, '2026-03-10T04:30:00.000Z', '2026-03-10T06:00:00.000Z', 'CHECKED_OUT'); // wait 10, stay 90
  visit(c2, d1, '2026-03-10T06:30:00.000Z', '2026-03-10T07:30:00.000Z', 'CHECKED_OUT'); // wait 20, stay 60
  visit(c3, d1, '2026-03-10T07:30:00.000Z', null, 'IN_PROGRESS'); // wait 30, not checked out
  visit(c4, d1, null, null, 'NO_SHOW');
  visit(c5, '2026-03-11', '2026-03-11T04:00:00.000Z', null, 'WAITING', 1); // walk-in, no interview started
});

const sum = (r: any, label: string) => r.body.summary.find((s: any) => s.label === label)?.value;

describe('RPT-01..03: interview reports', () => {
  it('RPT-01: daily lists that day’s interviews with the right counts', async () => {
    const r = await get('daily?date=2026-03-10');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ from: '2026-03-10', to: '2026-03-10', timezone: 'Asia/Kolkata' });
    expect(r.body.page.totalElements).toBe(4);
    expect([sum(r, 'Total interviews'), sum(r, 'Completed'), sum(r, 'No-shows'), sum(r, 'Cancelled')]).toEqual([4, 3, 1, 0]);
    expect(r.body.page.content[0]).toMatchObject({ date: '2026-03-10', time: '10:00', candidate: 'Cand One', round: 'Technical', interviewer: 'Anita Rao', status: 'Completed' });
    expect(r.body.chart.labels).toEqual(['Completed', 'No Show']);
  });
  it('RPT-02: weekly gives one row per day Monday to Sunday with correct totals', async () => {
    const r = await get('weekly?date=2026-03-12');
    expect(r.body).toMatchObject({ from: '2026-03-09', to: '2026-03-15' });
    expect(r.body.page.content.map((d: any) => [d.date, d.total])).toEqual([['2026-03-09', 0], ['2026-03-10', 4], ['2026-03-11', 1], ['2026-03-12', 1], ['2026-03-13', 0], ['2026-03-14', 0], ['2026-03-15', 0]]);
    expect(r.body.page.content[1]).toMatchObject({ completed: 3, noShow: 1 });
    expect(sum(r, 'Total interviews')).toBe(6);
  });
  it('RPT-03: monthly covers the whole month', async () => {
    const r = await get('monthly?date=2026-03-20&size=50');
    expect(r.body).toMatchObject({ from: '2026-03-01', to: '2026-03-31' });
    expect(r.body.page.totalElements).toBe(31);
    expect(sum(r, 'Total interviews')).toBe(6);
    expect(sum(await get('monthly?date=2026-04-02'), 'Total interviews')).toBe(0);
  });
});

describe('RPT-04..06: candidate reports', () => {
  it('RPT-04: attendance shows entry, exit and duration in the configured timezone', async () => {
    const r = await get('attendance?from=2026-03-10&to=2026-03-10');
    expect(r.body.page.totalElements).toBe(4);
    expect(r.body.page.content[0]).toMatchObject({ candidate: 'Cand One', entry: '10:00', exit: '11:30', duration: 90, status: 'Checked Out', walkIn: 'No' });
    expect([sum(r, 'Checked in'), sum(r, 'Checked out'), sum(r, 'No-shows')]).toEqual([3, 2, 1]);
  });
  it('RPT-05: no-show report has only no-shows', async () => {
    const r = await get('no-show?from=2026-03-01&to=2026-03-31');
    expect(r.body.page.content.map((x: any) => [x.candidate, x.status])).toEqual([['Cand Four', 'No Show']]);
  });
  it('RPT-06: walk-in report has only walk-ins', async () => {
    const r = await get('walk-in?from=2026-03-01&to=2026-03-31');
    expect(r.body.page.content.map((x: any) => [x.candidate, x.walkIn])).toEqual([['Cand Five', 'Yes']]);
  });
});

describe('RPT-07..09: breakdowns', () => {
  it('RPT-07: interviewer-wise counts', async () => {
    const r = await get('interviewer-wise?from=2026-03-10&to=2026-03-12');
    expect(r.body.page.content.map((x: any) => [x.name, x.total, x.completed, x.cancelled, x.noShow, x.avgDuration])).toEqual([['Anita Rao', 4, 2, 1, 0, 45], ['Vikram Singh', 2, 1, 0, 1, null]]);
  });
  it('RPT-08: department-wise counts', async () => {
    const r = await get('department-wise?from=2026-03-10&to=2026-03-12');
    expect(r.body.page.content.map((x: any) => [x.name, x.total])).toEqual([['Engineering', 4], ['Human Resources', 2]]);
  });
  it('RPT-09: round-wise counts', async () => {
    const r = await get('round-wise?from=2026-03-10&to=2026-03-12');
    expect(r.body.page.content.map((x: any) => [x.name, x.total])).toEqual([['Technical', 4], ['HR', 2]]);
  });
});

describe('RPT-10..13: time reports', () => {
  it('RPT-10: average waiting time is 20 minutes from waits of 10, 20 and 30', async () => {
    const r = await get('waiting-time?from=2026-03-10&to=2026-03-10');
    expect(r.body.page.content.map((x: any) => x.waiting)).toEqual([10, 20, 30]);
    expect([sum(r, 'Average waiting (min)'), sum(r, 'Longest wait (min)')]).toEqual([20, 30]);
  });
  it('RPT-13: visits without a start (walk-in still waiting, no-show) are excluded and counted, and the rule is shown', async () => {
    const r = await get('waiting-time?from=2026-03-10&to=2026-03-11');
    expect([sum(r, 'Visits counted'), sum(r, 'Excluded (incomplete)')]).toEqual([3, 2]);
    expect(r.body.rule).toMatch(/excluded/i);
  });
  it('RPT-11/13: average interview duration is 45 minutes; the interview with no end is excluded', async () => {
    const r = await get('interview-duration?from=2026-03-10&to=2026-03-12');
    expect(r.body.page.content.map((x: any) => x.duration)).toEqual([60, 30]);
    expect([sum(r, 'Average duration (min)'), sum(r, 'Excluded (incomplete)')]).toEqual([45, 1]);
    expect(r.body.rule).toMatch(/actual start and an actual end/);
  });
  it('RPT-12/13: total visit duration adds checked-out visits only', async () => {
    const r = await get('visit-duration?from=2026-03-10&to=2026-03-11');
    expect(r.body.page.content.map((x: any) => x.duration)).toEqual([90, 60]);
    expect([sum(r, 'Total visit time'), sum(r, 'Average visit (min)'), sum(r, 'Excluded (not checked out)')]).toEqual(['2h 30m', 75, 3]);
  });
});

describe('RPT-14/15/20/22: filters, empty results, timezone', () => {
  it('RPT-14: date range boundaries are inclusive and local', async () => {
    expect((await get('daily?date=2026-03-10')).body.page.totalElements).toBe(4);
    expect((await get('attendance?from=2026-03-10&to=2026-03-11')).body.page.totalElements).toBe(5);
    expect((await get('attendance?from=2026-03-11&to=2026-03-11')).body.page.totalElements).toBe(1);
    expect((await get('round-wise?from=2026-03-10&to=2026-03-10')).body.summary[0].value).toBe(4);
  });
  it('RPT-15: department, interviewer and status filters work alone and together', async () => {
    const q = 'round-wise?from=2026-03-10&to=2026-03-12';
    expect(sum(await get(`${q}&departmentId=${hr}`), 'Total interviews')).toBe(2);
    expect(sum(await get(`${q}&interviewerId=${iv2}`), 'Total interviews')).toBe(2);
    expect(sum(await get(`${q}&status=COMPLETED`), 'Total interviews')).toBe(3);
    expect(sum(await get(`${q}&departmentId=${eng}&interviewerId=${iv1}&status=COMPLETED`), 'Total interviews')).toBe(2);
    expect(sum(await get(`${q}&departmentId=${hr}&interviewerId=${iv1}`), 'Total interviews')).toBe(0);
    expect((await get(`attendance?from=2026-03-10&to=2026-03-11&status=NO_SHOW`)).body.page.totalElements).toBe(1);
    expect((await get(`attendance?from=2026-03-10&to=2026-03-11&departmentId=${hr}`)).body.page.totalElements).toBe(2);
    expect((await get(`attendance?from=2026-03-10&to=2026-03-11&interviewerId=${iv2}`)).body.page.totalElements).toBe(2);
  });
  it('RPT-20: an empty range gives an empty page, zero summaries and a header-only CSV', async () => {
    const r = await get('attendance?from=2025-01-01&to=2025-01-02');
    expect(r.body.page).toMatchObject({ content: [], totalElements: 0 });
    const csv = await get('attendance/export?from=2025-01-01&to=2025-01-02&format=csv');
    expect(csv.text.replace('﻿', '').trim().split(/\r\n/)).toHaveLength(1);
  });
  it('RPT-22: a changed timezone changes the displayed times', async () => {
    db.prepare("UPDATE app_settings SET value = 'UTC' WHERE setting_key = 'timezone'").run();
    const r = await get('attendance?from=2026-03-10&to=2026-03-10');
    expect(r.body.timezone).toBe('UTC');
    expect(r.body.page.content[0]).toMatchObject({ entry: '04:30', exit: '06:00' });
    db.prepare("UPDATE app_settings SET value = 'Asia/Kolkata' WHERE setting_key = 'timezone'").run();
  });
  it('rejects bad input', async () => {
    expect((await get('daily?date=nope')).status).toBe(400);
    expect((await get('attendance?from=2026-03-10&to=2026-03-01')).status).toBe(400);
    expect((await get('attendance?from=2020-01-01&to=2026-01-01')).status).toBe(400);
    expect((await get('attendance?status=WHATEVER')).status).toBe(400);
    expect((await get('unknown-report')).status).toBe(400);
  });
});

describe('RPT-16..18: export', () => {
  it('RPT-16: CSV matches the screen, uses the same filters, and escapes commas and quotes', async () => {
    const q = 'daily?date=2026-03-12';
    const screen = (await get(q)).body.page.content;
    const res = await get(q.replace('daily?', 'daily/export?') + '&format=csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="daily-2026-03-12_to_2026-03-12\.csv"/);
    const lines = res.text.replace('﻿', '').trim().split('\r\n');
    expect(lines[0]).toBe('Date,Time,Candidate,Candidate ID,Round,Interviewer,Department,Mode,Status');
    expect(lines).toHaveLength(1 + screen.length);
    expect(lines[1]).toContain('"O\'Neil, ""Bob"""');
    const filtered = await get('round-wise/export?from=2026-03-10&to=2026-03-12&departmentId=' + hr + '&format=csv');
    expect(filtered.text.trim().split('\r\n')).toHaveLength(2);
  });
  it('RPT-17: Excel export is a valid workbook with the same rows', async () => {
    const res = await request(app).get('/api/reports/attendance/export?from=2026-03-10&to=2026-03-10&format=xlsx').set(admin).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (d: Buffer) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); });
    expect(res.headers['content-type']).toMatch(/spreadsheetml/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const ws = wb.worksheets[0]!;
    expect(ws.rowCount).toBe(5);
    expect(ws.getRow(1).getCell(2).value).toBe('Candidate');
    expect(ws.getRow(2).getCell(2).value).toBe('Cand One');
    expect(ws.getRow(2).getCell(7).value).toBe(90);
  });
  it('RPT-18: formula-looking cells are neutralised in exports', async () => {
    const c = cand('=HYPERLINK("http://x")', eng);
    interview(c, 'Technical', iv1, '2026-03-13T05:00:00.000Z', 'SCHEDULED');
    const res = await get('daily/export?date=2026-03-13&format=csv');
    expect(res.text).toContain("'=HYPERLINK");
    expect(res.text).not.toMatch(/,=HYPERLINK/);
  });
  it('exports are audited', () => {
    expect((db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE entity_type = 'Report' AND action = 'EXPORT'").get() as any).n).toBeGreaterThan(0);
  });
});

describe('RPT-19/21: charts and access', () => {
  it('RPT-19: chart numbers equal the table', async () => {
    const r = await get('interviewer-wise?from=2026-03-10&to=2026-03-12');
    expect(r.body.chart.labels).toEqual(r.body.page.content.map((x: any) => x.name));
    expect(r.body.chart.values).toEqual(r.body.page.content.map((x: any) => x.total));
    const w = await get('waiting-time?from=2026-03-10&to=2026-03-10');
    expect(w.body.chart.values.reduce((a: number, b: number) => a + b, 0)).toBe(3);
  });
  it('paging slices rows while summaries cover everything', async () => {
    const r = await get('monthly?date=2026-03-10&size=10&page=2');
    expect(r.body.page).toMatchObject({ page: 2, size: 10, totalElements: 31, totalPages: 4 });
    expect(r.body.page.content).toHaveLength(10);
    expect(sum(r, 'Total interviews')).toBe(7);
  });
  it('RPT-21: Admin and TA are allowed; Reception, Interviewer and anonymous are not', async () => {
    expect((await get('daily?date=2026-03-10', ta)).status).toBe(200);
    expect((await get('daily/export?date=2026-03-10', ta)).status).toBe(200);
    for (const email of ['reception@ta-ims.local', 'interviewer@ta-ims.local']) {
      const who = await login(email, 'Demo#Pass123');
      for (const path of ['', 'daily', 'daily/export']) {
        const res = await request(app).get(`/api/reports/${path}`).set(who);
        expect(res.status).toBe(403);
      }
    }
    expect((await request(app).get('/api/reports/daily')).status).toBe(401);
  });
});
