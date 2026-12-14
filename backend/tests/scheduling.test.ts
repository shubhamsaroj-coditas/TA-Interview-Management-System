import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { DateTime } from 'luxon';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;
let anita: number, vikram: number, meera: number, sanjay: number, aarav: number, diya: number;

/** A moment far enough ahead that demo data never collides: local time on day +10. */
const slot = (hhmm: string, dayOffset = 10): string => {
  const [h, m] = hhmm.split(':').map(Number);
  return DateTime.now().setZone('Asia/Kolkata').plus({ days: dayOffset }).set({ hour: h, minute: m, second: 0, millisecond: 0 }).toUTC().toISO()!;
};
const dateOf = (iso: string) => DateTime.fromISO(iso).setZone('Asia/Kolkata').toFormat('yyyy-LL-dd');

async function token(email: string, password = PW) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { Authorization: `Bearer ${res.body.accessToken}` };
}
const asTa = () => token('ta@ta-ims.local');
const asAdmin = () => token('admin@ta-ims.local', 'Admin#Test1');

const body = (over: Record<string, unknown> = {}) => ({
  candidateId: aarav, round: 'Technical Round 3', interviewerId: anita, panelIds: [], start: slot('10:00'), durationMin: 60,
  mode: 'ONLINE', meetingLink: 'https://meet.example.com/abc', ...over,
});
const create = async (over: Record<string, unknown> = {}, who?: { Authorization: string }) =>
  request(app).post('/api/interviews').set(who ?? (await asTa())).send(body(over));

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
  const iv = (n: string) => (db.prepare('SELECT id FROM interviewers WHERE name = ?').get(n) as { id: number }).id;
  const cd = (n: string) => (db.prepare('SELECT id FROM candidates WHERE full_name = ?').get(n) as { id: number }).id;
  anita = iv('Anita Rao'); vikram = iv('Vikram Singh'); meera = iv('Meera Nair'); sanjay = iv('Sanjay Kulkarni');
  aarav = cd('Aarav Mehta'); diya = cd('Diya Patel');
});

describe('SCH-01..09: creating an interview', () => {
  it('schedules for an existing candidate with panel members (SCH-01, SCH-06)', async () => {
    const res = await create({ panelIds: [vikram, meera, sanjay] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ candidateName: 'Aarav Mehta', round: 'Technical Round 3', status: 'SCHEDULED', interviewerName: 'Anita Rao', durationMin: 60, mode: 'ONLINE' });
    expect(res.body.panel.map((p: any) => p.name)).toEqual(['Meera Nair', 'Sanjay Kulkarni', 'Vikram Singh']);
    expect(res.body.end).toBe(DateTime.fromISO(res.body.start).plus({ minutes: 60 }).toUTC().toISO());
    expect(res.body.meetingLink).toBe('https://meet.example.com/abc');
  });

  it('appears on the dashboard upcoming list and in the calendar', async () => {
    const created = (await create()).body;
    const ta = await asTa();
    const up = await request(app).get('/api/dashboard/interviews?scope=upcoming&size=50&q=Aarav').set(ta);
    expect(up.body.content.some((r: any) => r.id === created.id)).toBe(true);
    const cal = await request(app).get(`/api/interviews/calendar?from=${dateOf(created.start)}&to=${dateOf(created.start)}`).set(ta);
    expect(cal.body.map((i: any) => i.id)).toEqual([created.id]);
  });

  it('SCH-17: several rounds per candidate', async () => {
    await create({ round: 'Round 3' });
    await create({ round: 'Round 4', start: slot('12:00') });
    const list = await request(app).get(`/api/interviews?candidateId=${aarav}&from=${dateOf(slot('10:00'))}&to=${dateOf(slot('10:00'))}`).set(await asTa());
    expect(list.body.totalElements).toBe(2);
  });

  it('SCH-03: reports every missing required field', async () => {
    const res = await request(app).post('/api/interviews').set(await asTa()).send({});
    expect(res.status).toBe(400);
    const fields = res.body.details.map((d: any) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['candidateId', 'round', 'interviewerId', 'start', 'durationMin', 'mode']));
  });

  it('SCH-04/05: rejects the past and non-positive durations', async () => {
    const past = await create({ start: new Date(Date.now() - 3_600_000).toISOString() });
    expect(past.status).toBe(400);
    expect(past.body.details[0]).toMatchObject({ field: 'start' });
    for (const durationMin of [0, -30, 2]) expect((await create({ durationMin })).status).toBe(400);
  });

  it('SCH-07: the interviewer cannot also be on the panel', async () => {
    const res = await create({ panelIds: [anita] });
    expect(res.status).toBe(400);
    expect(res.body.details[0].field).toBe('panelIds');
  });

  it('SCH-08/09: online needs a link, offline needs a room', async () => {
    const noLink = await create({ meetingLink: '' });
    expect(noLink.body.details[0]).toMatchObject({ field: 'meetingLink' });
    expect((await create({ meetingLink: 'not a url' })).status).toBe(400);
    const noRoom = await create({ mode: 'OFFLINE', meetingLink: undefined, room: '' });
    expect(noRoom.body.details[0]).toMatchObject({ field: 'room' });
    const ok = await create({ mode: 'OFFLINE', meetingLink: 'https://ignored.example.com', room: 'Room 4A' });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ room: 'Room 4A', meetingLink: null }); // the irrelevant field is dropped
  });

  it('SCH-16: inactive interviewers cannot be assigned', async () => {
    db.prepare(`UPDATE interviewers SET status = 'INACTIVE' WHERE id = ?`).run(vikram);
    const asLead = await create({ interviewerId: vikram });
    expect(asLead.status).toBe(400);
    expect(asLead.body.details[0].message).toMatch(/inactive/);
    expect((await create({ panelIds: [vikram] })).status).toBe(400);
    const lookup = await request(app).get('/api/lookups/interviewers').set(await asTa());
    expect(lookup.body.map((i: any) => i.name)).not.toContain('Vikram Singh');
  });

  it('rejects unknown candidates and interviewers', async () => {
    expect((await create({ candidateId: 99999 })).status).toBe(400);
    expect((await create({ interviewerId: 99999 })).status).toBe(400);
  });
});

describe('SCH-10..14: conflicts', () => {
  it('SCH-10: rejects an overlapping slot for the interviewer, naming who and when', async () => {
    await create({ start: slot('10:00') });
    const res = await create({ candidateId: diya, start: slot('10:30') });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Anita Rao is already booked/);
    expect(res.body.details[0].field).toBe('interviewerId');
  });

  it('SCH-11: rejects when a panel member is busy', async () => {
    await create({ start: slot('10:00'), panelIds: [meera] });
    const res = await create({ candidateId: diya, interviewerId: sanjay, panelIds: [meera], start: slot('10:30') });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Meera Nair/);
  });

  it('SCH-12: back-to-back is allowed', async () => {
    await create({ start: slot('10:00') });
    expect((await create({ candidateId: diya, start: slot('11:00') })).status).toBe(201);
    expect((await create({ candidateId: diya, round: 'Early', start: slot('09:00') })).status).toBe(201);
  });

  it('SCH-13: a panel booking blocks the same person as lead', async () => {
    await create({ start: slot('10:00'), interviewerId: sanjay, panelIds: [anita] });
    const res = await create({ candidateId: diya, start: slot('10:30') }); // Anita as lead
    expect(res.status).toBe(409);
  });

  it('SCH-14: Admin cannot override a conflict', async () => {
    await create({ start: slot('10:00') });
    expect((await create({ candidateId: diya, start: slot('10:15') }, await asAdmin())).status).toBe(409);
    expect((await create({ candidateId: diya, start: slot('15:00') }, await asAdmin())).status).toBe(201); // but Admin may schedule
  });

  it('also stops the candidate being in two interviews at once', async () => {
    await create({ start: slot('10:00') });
    const res = await create({ interviewerId: vikram, start: slot('10:30') }); // same candidate, free interviewer
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already has/);
  });

  it('SCH-21/22: a cancelled slot can be reused', async () => {
    const first = (await create({ start: slot('10:00') })).body;
    expect((await request(app).post(`/api/interviews/${first.id}/cancel`).set(await asTa()).send({ reason: 'Not needed any more' })).status).toBe(200);
    expect((await create({ candidateId: diya, start: slot('10:00') })).status).toBe(201);
  });
});

describe('SCH-15: availability', () => {
  it('lists busy and free slots for the day', async () => {
    await create({ start: slot('10:00'), durationMin: 60 });
    await create({ candidateId: diya, start: slot('14:00'), durationMin: 30, interviewerId: sanjay, panelIds: [anita] });
    const res = await request(app).get(`/api/interviews/availability?interviewerId=${anita}&date=${dateOf(slot('10:00'))}`).set(await asTa());
    expect(res.status).toBe(200);
    expect(res.body.busy.map((b: any) => [b.start, b.end])).toEqual([[slot('10:00'), slot('11:00')], [slot('14:00'), slot('14:30')]]);
    expect(res.body.free.map((f: any) => [f.start, f.end])).toEqual([[slot('09:00'), slot('10:00')], [slot('11:00'), slot('14:00')], [slot('14:30'), slot('19:00')]]);
    const empty = await request(app).get(`/api/interviews/availability?interviewerId=${meera}&date=${dateOf(slot('10:00'))}`).set(await asTa());
    expect(empty.body.free).toEqual([{ start: slot('09:00'), end: slot('19:00') }]);
    expect((await request(app).get('/api/interviews/availability?interviewerId=9999&date=2026-01-01').set(await asTa())).status).toBe(404);
  });
});

describe('SCH-18..20, 23: reschedule', () => {
  const reschedule = async (id: number, over: Record<string, unknown> = {}, who?: { Authorization: string }) => {
    const { candidateId, round, ...rest } = body();
    return request(app).post(`/api/interviews/${id}/reschedule`).set(who ?? (await asTa())).send({ ...rest, reason: 'Candidate requested a new time', ...over });
  };

  it('keeps the same record and stores each change in history (SCH-18, SCH-19)', async () => {
    const created = (await create({ start: slot('10:00') })).body;
    const first = await reschedule(created.id, { start: slot('11:00') });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ id: created.id, start: slot('11:00'), status: 'SCHEDULED' });
    await reschedule(created.id, { start: slot('12:00'), interviewerId: vikram, reason: 'Anita is unavailable' });
    const detail = (await request(app).get(`/api/interviews/${created.id}`).set(await asTa())).body;
    expect(detail.history).toHaveLength(2);
    expect(detail.history[0]).toMatchObject({ oldStart: slot('11:00'), newStart: slot('12:00'), oldInterviewer: 'Anita Rao', newInterviewer: 'Vikram Singh', reason: 'Anita is unavailable', changedBy: 'Neha Kapoor' });
    expect(detail.history[1]).toMatchObject({ oldStart: slot('10:00'), newStart: slot('11:00'), reason: 'Candidate requested a new time' });
    expect(detail.history[0].changedAt).toMatch(/Z$/);
    const audit = db.prepare(`SELECT COUNT(*) n FROM audit_logs WHERE entity_type='Interview' AND entity_id = ? AND action = 'RESCHEDULE'`).get(String(created.id)) as any;
    expect(audit.n).toBe(2); // SCH-29
  });

  it('requires a reason and an actual change', async () => {
    const created = (await create({ start: slot('10:00') })).body;
    const noReason = await reschedule(created.id, { start: slot('11:00'), reason: '' });
    expect(noReason.body.details[0].field).toBe('reason');
    const same = await reschedule(created.id, {});
    expect(same.status).toBe(400);
    expect(same.body.details[0].message).toMatch(/Change/);
  });

  it('SCH-20: rejects a busy target, and can overlap its own old slot', async () => {
    await create({ candidateId: diya, start: slot('13:00') });
    const mine = (await create({ start: slot('10:00') })).body;
    expect((await reschedule(mine.id, { start: slot('13:30') })).status).toBe(409);
    expect((await reschedule(mine.id, { start: slot('10:30') })).status).toBe(200); // overlaps only itself
    expect((await reschedule(mine.id, { start: new Date(Date.now() - 60_000).toISOString() })).status).toBe(400);
  });

  it('SCH-23: cannot reschedule completed or cancelled interviews', async () => {
    const done = (await request(app).get('/api/dashboard/interviews?status=COMPLETED').set(await asTa())).body.content[0];
    expect((await reschedule(done.id, { start: slot('10:00') })).status).toBe(409);
    const cancelled = (await create({ start: slot('16:00') })).body;
    await request(app).post(`/api/interviews/${cancelled.id}/cancel`).set(await asTa()).send({ reason: 'Not required' });
    expect((await reschedule(cancelled.id, { start: slot('17:00') })).status).toBe(409);
    expect((await reschedule(99999, { start: slot('17:00') })).status).toBe(404);
  });
});

describe('SCH-24/25: calendar and list', () => {
  it('returns interviews for a day, a week and a month window', async () => {
    const a = (await create({ start: slot('10:00', 10) })).body;
    const b = (await create({ candidateId: diya, start: slot('10:00', 13) })).body;
    const c = (await create({ candidateId: diya, round: 'Far', start: slot('10:00', 45), interviewerId: meera })).body;
    const ta = await asTa();
    const get = async (from: string, to: string) => (await request(app).get(`/api/interviews/calendar?from=${from}&to=${to}`).set(ta)).body.map((i: any) => i.id);
    expect(await get(dateOf(a.start), dateOf(a.start))).toEqual([a.id]);
    expect(await get(dateOf(a.start), dateOf(b.start))).toEqual([a.id, b.id]);
    const wide = await get(dateOf(a.start), dateOf(c.start));
    expect(wide).toEqual([a.id, b.id, c.id]);
    expect((await request(app).get('/api/interviews/calendar?from=2026-02-01&to=2026-01-01').set(ta)).status).toBe(400);
    const first = (await request(app).get(`/api/interviews/calendar?from=${dateOf(a.start)}&to=${dateOf(a.start)}`).set(ta)).body[0];
    expect(first).toMatchObject({ candidateName: 'Aarav Mehta', interviewerName: 'Anita Rao', start: slot('10:00', 10), end: slot('11:00', 10) });
  });

  it('lists with filters, paging and sorting', async () => {
    await create({ start: slot('10:00', 20) });
    await create({ candidateId: diya, start: slot('11:00', 20), interviewerId: vikram });
    const ta = await asTa();
    const day = dateOf(slot('10:00', 20));
    const all = await request(app).get(`/api/interviews?from=${day}&to=${day}&sort=candidateName,desc`).set(ta);
    expect(all.body.content.map((r: any) => r.candidateName)).toEqual(['Diya Patel', 'Aarav Mehta']);
    expect((await request(app).get(`/api/interviews?from=${day}&to=${day}&interviewerId=${vikram}`).set(ta)).body.totalElements).toBe(1);
    expect((await request(app).get(`/api/interviews?from=${day}&to=${day}&q=aarav`).set(ta)).body.totalElements).toBe(1);
    expect((await request(app).get(`/api/interviews?from=${day}&to=${day}&size=1&page=2`).set(ta)).body).toMatchObject({ totalElements: 2, totalPages: 2 });
  });

  it('interviewers see only their own interviews and cannot open others', async () => {
    const mine = (await create({ start: slot('10:00', 30) })).body; // Anita = the demo interviewer account
    const other = (await create({ candidateId: diya, start: slot('10:00', 30), interviewerId: vikram })).body;
    const me = await token('interviewer@ta-ims.local');
    const day = dateOf(mine.start);
    expect((await request(app).get(`/api/interviews/calendar?from=${day}&to=${day}`).set(me)).body.map((i: any) => i.id)).toEqual([mine.id]);
    expect((await request(app).get(`/api/interviews?from=${day}&to=${day}`).set(me)).body.totalElements).toBe(1);
    expect((await request(app).get(`/api/interviews/${other.id}`).set(me)).status).toBe(404);
    expect((await request(app).get(`/api/interviews/${mine.id}`).set(me)).status).toBe(200);
  });
});

describe('SCH-26/27/28/29: permissions and audit', () => {
  it('Reception and Interviewer cannot schedule, reschedule or look up candidates', async () => {
    const created = (await create()).body;
    for (const who of [await token('reception@ta-ims.local'), await token('interviewer@ta-ims.local')]) {
      expect((await create({ start: slot('15:00') }, who)).status).toBe(403);
      const { candidateId, round, ...rest } = body({ start: slot('16:00') });
      expect((await request(app).post(`/api/interviews/${created.id}/reschedule`).set(who).send({ ...rest, reason: 'Trying anyway' })).status).toBe(403);
      expect((await request(app).get('/api/lookups/candidates?q=a').set(who)).status).toBe(403);
    }
    expect((await request(app).post('/api/interviews').send(body())).status).toBe(401);
  });

  it('candidate lookup finds by name, code, email or phone', async () => {
    const ta = await asTa();
    const byName = await request(app).get('/api/lookups/candidates?q=aarav').set(ta);
    expect(byName.body[0]).toMatchObject({ fullName: 'Aarav Mehta', position: 'Senior Angular Developer', department: 'Engineering', email: 'aarav.mehta@example.com' });
    expect((await request(app).get(`/api/lookups/candidates?q=${byName.body[0].code}`).set(ta)).body).toHaveLength(1);
    expect((await request(app).get('/api/lookups/candidates?q=zzzz').set(ta)).body).toEqual([]);
  });

  it('writes an audit entry when an interview is created', async () => {
    const created = (await create()).body;
    const row = db.prepare(`SELECT performed_by AS by, new_value AS v FROM audit_logs WHERE entity_type='Interview' AND action='CREATE' AND entity_id = ?`).get(String(created.id)) as any;
    expect(row.v).toBe(created.start);
    expect(row.by).not.toBeNull();
  });
});
