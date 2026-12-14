import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import type { Db } from '../src/db/database.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;
let seq = 0;

async function token(email: string, password = PW) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { Authorization: `Bearer ${res.body.accessToken}` };
}
const asAdmin = () => token('admin@ta-ims.local', 'Admin#Test1');
const asTa = () => token('ta@ta-ims.local');
const asReception = () => token('reception@ta-ims.local');
const asAnita = () => token('interviewer@ta-ims.local'); // linked to Anita Rao

/** A new interviewer with a login that works (same password as the demo users). */
async function newInterviewerLogin(name: string) {
  const n = ++seq;
  const email = `iv${n}@ta-ims.local`;
  const hash = (db.prepare(`SELECT password_hash h FROM users WHERE email = 'ta@ta-ims.local'`).get() as any).h;
  const uid = Number(db.prepare('INSERT INTO users (full_name, email, password_hash) VALUES (?,?,?)').run(name, email, hash).lastInsertRowid);
  db.prepare(`INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = 'INTERVIEWER'`).run(uid);
  const id = Number(db.prepare('INSERT INTO interviewers (employee_id, user_id, name, email) VALUES (?,?,?,?)').run(`X${n}`, uid, name, `${n}-${email}`).lastInsertRowid);
  return { id, auth: await token(email) };
}
const anitaId = () => (db.prepare(`SELECT id FROM interviewers WHERE name = 'Anita Rao'`).get() as any).id as number;
const candId = (name: string) => (db.prepare('SELECT id FROM candidates WHERE full_name = ?').get(name) as any).id as number;
let when = 0;
const interview = (candidate: string, lead: number, status: string, panel: number[] = [], round = `Round ${++when}`) => {
  const start = new Date(Date.now() - (50 - when) * 3_600_000).toISOString();
  const id = Number(db.prepare(`INSERT INTO interviews (candidate_id, round_name, interviewer_id, scheduled_start, expected_duration_min, scheduled_end, mode, status) VALUES (?,?,?,?,60,?, 'OFFLINE', ?)`)
    .run(candId(candidate), round, lead, start, start, status).lastInsertRowid);
  for (const p of panel) db.prepare('INSERT INTO interview_panel_members (interview_id, interviewer_id) VALUES (?,?)').run(id, p);
  return id;
};
const fb = (interviewId: number, over: Record<string, unknown> = {}) => ({
  interviewId, technicalRating: 4, communicationRating: 5, problemSolvingRating: 3, overallRating: 4, comments: 'Solid.', recommendation: 'NEXT_ROUND', ...over,
});
const submit = (who: { Authorization: string }, interviewId: number, over: Record<string, unknown> = {}) => request(app).post('/api/feedback').set(who).send(fb(interviewId, over));

beforeEach(() => {
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
  when = 0;
});

describe('FDB-01..07: submitting', () => {
  it('FDB-01/09: the lead interviewer submits; the server sets the timestamp and ignores one sent', async () => {
    const lead = await newInterviewerLogin('Lead One');
    const iv = interview('Tara Bansal', lead.id, 'COMPLETED');
    const before = Date.now();
    const res = await request(app).post('/api/feedback').set(lead.auth).send({ ...fb(iv), submittedAt: '2001-01-01T00:00:00.000Z' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ interviewId: iv, candidateName: 'Tara Bansal', interviewerName: 'Lead One', technicalRating: 4, communicationRating: 5, problemSolvingRating: 3, overallRating: 4, comments: 'Solid.', recommendation: 'NEXT_ROUND' });
    expect(res.body.submittedAt).toMatch(/Z$/);
    expect(Date.parse(res.body.submittedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(db.prepare(`SELECT COUNT(*) n FROM audit_logs WHERE entity_type='Feedback' AND action='SUBMIT'`).get()).toEqual({ n: 1 });
  });

  it('FDB-02: a panel member submits separately from the lead', async () => {
    const lead = await newInterviewerLogin('Lead Two');
    const panel = await newInterviewerLogin('Panel Two');
    const iv = interview('Tara Bansal', lead.id, 'COMPLETED', [panel.id]);
    expect((await submit(lead.auth, iv)).status).toBe(201);
    expect((await submit(panel.auth, iv, { recommendation: 'REJECTED', overallRating: 2 })).status).toBe(201);
    expect(db.prepare('SELECT COUNT(*) n FROM interview_feedback WHERE interview_id = ?').get(iv)).toEqual({ n: 2 });
  });

  it('FDB-03: someone not on the interview cannot submit; neither can staff or Reception', async () => {
    const lead = await newInterviewerLogin('Lead Three');
    const outsider = await newInterviewerLogin('Outsider');
    const iv = interview('Tara Bansal', lead.id, 'COMPLETED');
    expect((await submit(outsider.auth, iv)).status).toBe(403);
    expect((await submit(await asTa(), iv)).status).toBe(403);
    expect((await submit(await asAdmin(), iv)).status).toBe(403);
    expect((await submit(await asReception(), iv)).status).toBe(403);
    expect((await request(app).post('/api/feedback').send(fb(iv))).status).toBe(401);
    expect(db.prepare('SELECT COUNT(*) n FROM interview_feedback').get()).toEqual({ n: 0 });
  });

  it('FDB-04: a second submission by the same person is refused and the first stays', async () => {
    const lead = await newInterviewerLogin('Lead Four');
    const iv = interview('Tara Bansal', lead.id, 'COMPLETED');
    await submit(lead.auth, iv);
    const again = await submit(lead.auth, iv, { overallRating: 1 });
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/already submitted/);
    expect(db.prepare('SELECT overall_rating o FROM interview_feedback WHERE interview_id = ?').get(iv)).toEqual({ o: 4 });
  });

  it('FDB-05: ratings must be whole numbers from 1 to 5', async () => {
    const lead = await newInterviewerLogin('Lead Five');
    const iv = interview('Tara Bansal', lead.id, 'COMPLETED');
    for (const bad of [0, 6, -1, 2.5, 'x']) {
      const res = await submit(lead.auth, iv, { technicalRating: bad });
      expect(res.status).toBe(400);
      expect(res.body.details[0].field).toBe('technicalRating');
    }
    for (const field of ['communicationRating', 'problemSolvingRating', 'overallRating']) expect((await submit(lead.auth, iv, { [field]: 7 })).status).toBe(400);
    expect((await submit(lead.auth, iv, { technicalRating: 1, communicationRating: 5 })).status).toBe(201); // edges allowed
  });

  it('FDB-06/07: requires all ratings and a valid recommendation; the four options work', async () => {
    const lead = await newInterviewerLogin('Lead Six');
    const empty = await request(app).post('/api/feedback').set(lead.auth).send({});
    expect(empty.status).toBe(400);
    expect(empty.body.details.map((d: any) => d.field)).toEqual(expect.arrayContaining(['interviewId', 'technicalRating', 'communicationRating', 'problemSolvingRating', 'overallRating', 'recommendation']));
    const iv = interview('Tara Bansal', lead.id, 'COMPLETED');
    expect((await submit(lead.auth, iv, { recommendation: 'MAYBE' })).status).toBe(400);
    expect((await submit(lead.auth, iv, { comments: 'x'.repeat(2001) })).status).toBe(400);
    for (const [i, rec] of ['SELECTED', 'REJECTED', 'ON_HOLD', 'NEXT_ROUND'].entries()) {
      const p = await newInterviewerLogin(`Rec ${i}`);
      const j = interview('Tara Bansal', p.id, 'COMPLETED');
      expect((await submit(p.auth, j, { recommendation: rec, comments: '' })).body.recommendation).toBe(rec);
    }
    expect((await submit(lead.auth, 9999)).status).toBe(404);
  });

  it('FDB-10: feedback is accepted only once the interview is completed', async () => {
    const lead = await newInterviewerLogin('Lead Ten');
    for (const status of ['SCHEDULED', 'IN_PROGRESS', 'CANCELLED', 'NO_SHOW']) {
      const res = await submit(lead.auth, interview('Tara Bansal', lead.id, status));
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/completed/);
    }
  });
});

describe('FDB-08/11/12/13: viewing as staff', () => {
  it('FDB-08: feedback is grouped by round for a candidate, with an average per round', async () => {
    const a = await newInterviewerLogin('Round A');
    const b = await newInterviewerLogin('Round B');
    const r1 = interview('Tara Bansal', a.id, 'COMPLETED', [b.id], 'Technical');
    const r2 = interview('Tara Bansal', b.id, 'COMPLETED', [], 'HR');
    await submit(a.auth, r1, { overallRating: 5 });
    await submit(b.auth, r1, { overallRating: 3 });
    await submit(b.auth, r2, { overallRating: 2 });
    const res = await request(app).get(`/api/feedback/candidate/${candId('Tara Bansal')}`).set(await asTa());
    expect(res.status).toBe(200);
    expect(res.body.map((r: any) => [r.round, r.feedback.length, r.averageOverall])).toEqual([['Technical', 2, 4], ['HR', 1, 2]]);
    expect((await request(app).get('/api/feedback/candidate/9999').set(await asTa())).status).toBe(404);
  });

  it('FDB-11/12: Admin and TA see all feedback with filters, sorting and paging', async () => {
    const a = await newInterviewerLogin('Viewer A');
    const b = await newInterviewerLogin('Viewer B');
    const i1 = interview('Tara Bansal', a.id, 'COMPLETED', [b.id]);
    const i2 = interview('Dev Malhotra', b.id, 'COMPLETED');
    await submit(a.auth, i1, { recommendation: 'SELECTED' });
    await submit(b.auth, i1, { recommendation: 'REJECTED' });
    await submit(b.auth, i2, { recommendation: 'REJECTED' });
    for (const who of [await asAdmin(), await asTa()]) {
      expect((await request(app).get('/api/feedback').set(who)).body.totalElements).toBe(3);
    }
    const ta = await asTa();
    expect((await request(app).get('/api/feedback?recommendation=REJECTED').set(ta)).body.totalElements).toBe(2);
    expect((await request(app).get('/api/feedback?q=dev').set(ta)).body.content.map((f: any) => f.candidateName)).toEqual(['Dev Malhotra']);
    expect((await request(app).get('/api/feedback?q=viewer a').set(ta)).body.totalElements).toBe(1);
    expect((await request(app).get(`/api/feedback?interviewId=${i1}`).set(ta)).body.totalElements).toBe(2);
    const today = new Date().toISOString().slice(0, 10);
    expect((await request(app).get(`/api/feedback?from=${today}&to=${today}`).set(ta)).body.totalElements).toBe(3);
    expect((await request(app).get('/api/feedback?from=2020-01-01&to=2020-01-02').set(ta)).body.totalElements).toBe(0);
    expect((await request(app).get('/api/feedback?size=2&page=2&sort=overallRating,asc').set(ta)).body).toMatchObject({ page: 2, totalElements: 3, totalPages: 2 });
    const one = (await request(app).get('/api/feedback').set(ta)).body.content[0];
    expect((await request(app).get(`/api/feedback/${one.id}`).set(ta)).status).toBe(200);
  });

  it('FDB-13: Reception gets 403 everywhere and no data', async () => {
    const lead = await newInterviewerLogin('Lead R');
    const iv = interview('Tara Bansal', lead.id, 'COMPLETED');
    await submit(lead.auth, iv);
    const rec = await asReception();
    for (const path of ['/api/feedback', '/api/feedback/pending', `/api/feedback/interview/${iv}`, `/api/feedback/candidate/${candId('Tara Bansal')}`, '/api/feedback/1']) {
      const res = await request(app).get(path).set(rec);
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toMatch(/Solid|rating/i);
    }
    expect((await request(app).get('/api/feedback')).status).toBe(401);
  });
});

describe('FDB-14/15/16: interviewers see only their own', () => {
  it('FDB-14: panelist A never sees panelist B’s feedback in any endpoint or filter', async () => {
    const a = await newInterviewerLogin('Panelist A');
    const b = await newInterviewerLogin('Panelist B');
    const iv = interview('Tara Bansal', a.id, 'COMPLETED', [b.id], 'Joint');
    const fa = (await submit(a.auth, iv, { comments: 'A says fine', recommendation: 'SELECTED' })).body;
    const fbk = (await submit(b.auth, iv, { comments: 'B says no', recommendation: 'REJECTED' })).body;

    const list = (await request(app).get('/api/feedback').set(a.auth)).body;
    expect(list.content.map((f: any) => f.id)).toEqual([fa.id]);
    expect((await request(app).get('/api/feedback?recommendation=REJECTED').set(a.auth)).body.totalElements).toBe(0);
    expect((await request(app).get('/api/feedback?q=Panelist B').set(a.auth)).body.totalElements).toBe(0);
    expect((await request(app).get(`/api/feedback?interviewId=${iv}`).set(a.auth)).body.content.map((f: any) => f.id)).toEqual([fa.id]);

    const forInterview = (await request(app).get(`/api/feedback/interview/${iv}`).set(a.auth)).body;
    expect(forInterview.items.map((f: any) => f.id)).toEqual([fa.id]);
    expect(forInterview.canSubmit).toBe(false);
    const forCandidate = (await request(app).get(`/api/feedback/candidate/${candId('Tara Bansal')}`).set(a.auth)).body;
    expect(forCandidate).toHaveLength(1);
    expect(forCandidate[0].feedback.map((f: any) => f.id)).toEqual([fa.id]);
    expect((await request(app).get(`/api/feedback/${fbk.id}`).set(a.auth)).status).toBe(404);
    for (const path of ['/api/feedback', `/api/feedback/interview/${iv}`, `/api/feedback/candidate/${candId('Tara Bansal')}`]) {
      expect(JSON.stringify((await request(app).get(path).set(a.auth)).body)).not.toMatch(/B says no/);
    }
  });

  it('FDB-15: an interviewer who was not on the interview gets 403', async () => {
    const lead = await newInterviewerLogin('Lead X');
    const outsider = await newInterviewerLogin('Outsider X');
    const iv = interview('Tara Bansal', lead.id, 'COMPLETED');
    await submit(lead.auth, iv);
    expect((await request(app).get(`/api/feedback/interview/${iv}`).set(outsider.auth)).status).toBe(403);
    expect((await request(app).get('/api/feedback').set(outsider.auth)).body.totalElements).toBe(0);
    // Not on this candidate at all: 404, the same answer as for a candidate that does not exist, so ids cannot be probed
    expect((await request(app).get(`/api/feedback/candidate/${candId('Tara Bansal')}`).set(outsider.auth)).status).toBe(404);
  });

  it('FDB-16: after submitting, the interviewer sees their own entry with its timestamp, and it leaves the to-do list', async () => {
    const me = await newInterviewerLogin('Me Myself');
    const iv = interview('Tara Bansal', me.id, 'COMPLETED', [], 'Final');
    const pending = (await request(app).get('/api/feedback/pending').set(me.auth)).body;
    expect(pending).toEqual([expect.objectContaining({ interviewId: iv, round: 'Final', candidateName: 'Tara Bansal', role: 'LEAD' })]);
    const before = (await request(app).get(`/api/feedback/interview/${iv}`).set(me.auth)).body;
    expect(before).toMatchObject({ canSubmit: true, items: [] });
    await submit(me.auth, iv);
    expect((await request(app).get('/api/feedback/pending').set(me.auth)).body).toEqual([]);
    const mine = (await request(app).get('/api/feedback').set(me.auth)).body.content;
    expect(mine).toHaveLength(1);
    expect(mine[0].submittedAt).toMatch(/Z$/);
  });

  it('the pending list covers only completed interviews of this person, as lead or panel', async () => {
    const a = await newInterviewerLogin('Pend A');
    const b = await newInterviewerLogin('Pend B');
    interview('Tara Bansal', a.id, 'COMPLETED');
    interview('Dev Malhotra', b.id, 'COMPLETED', [a.id]);
    interview('Saanvi Iyer', a.id, 'SCHEDULED');
    interview('Arjun Nambiar', b.id, 'COMPLETED');
    const list = (await request(app).get('/api/feedback/pending').set(a.auth)).body;
    expect(list.map((p: any) => [p.candidateName, p.role]).sort()).toEqual([['Dev Malhotra', 'PANEL'], ['Tara Bansal', 'LEAD']]);
    expect((await request(app).get('/api/feedback/pending').set(await asTa())).status).toBe(403);
  });

  it('the demo interviewer account (Anita) can give feedback on her completed demo interview', async () => {
    const me = await asAnita();
    const pending = (await request(app).get('/api/feedback/pending').set(me)).body;
    expect(pending.some((p: any) => p.candidateName === 'Aarav Mehta')).toBe(true);
    const iv = pending.find((p: any) => p.candidateName === 'Aarav Mehta').interviewId;
    expect((await submit(me, iv)).status).toBe(201);
    expect((await request(app).get('/api/feedback').set(await asAdmin())).body.content[0]).toMatchObject({ interviewerId: anitaId(), candidateName: 'Aarav Mehta' });
  });
});
