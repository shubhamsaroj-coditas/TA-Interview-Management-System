import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import type { Db } from '../src/db/database.js';
import { detectResume, purgeUploads } from '../src/services/candidateService.js';

const PW = 'Demo#Pass123';
let db: Db;
let app: Express;

const pdf = (extra = '') => Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n${extra}%%EOF`);
const docx = () => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('....[Content_Types].xml word/document.xml')]);
const doc = () => Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(32)]);

async function token(email: string, password = PW) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { Authorization: `Bearer ${res.body.accessToken}` };
}
const asTa = () => token('ta@ta-ims.local');
const asAdmin = () => token('admin@ta-ims.local', 'Admin#Test1');
const asReception = () => token('reception@ta-ims.local');
const asInterviewer = () => token('interviewer@ta-ims.local');

const body = (over: Record<string, unknown> = {}) => ({
  fullName: 'Nisha Verma', email: 'nisha.verma@example.com', mobile: '+91 98200 11122', position: 'Data Analyst', totalExperienceYears: 3, source: 'Referral', ...over,
});
const create = async (over: Record<string, unknown> = {}, who?: { Authorization: string }) => request(app).post('/api/candidates').set(who ?? (await asTa())).send(body(over));
const upload = async (id: number, data: Buffer, name: string, who?: { Authorization: string }) =>
  request(app).put(`/api/candidates/${id}/resume`).set(who ?? (await asTa())).set('X-File-Name', encodeURIComponent(name)).set('Content-Type', 'application/octet-stream').send(data);
const idOf = (name: string) => (db.prepare('SELECT id FROM candidates WHERE full_name = ?').get(name) as { id: number }).id;

beforeEach(() => {
  purgeUploads();
  ({ db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: true, demoPassword: PW }));
  app = createApp({ db });
});
afterAll(() => purgeUploads());

describe('CAN-01..07: creating candidates', () => {
  it('creates with an auto-generated ID and shows who created it (CAN-01)', async () => {
    const res = await create();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ fullName: 'Nisha Verma', email: 'nisha.verma@example.com', position: 'Data Analyst', totalExperienceYears: 3, source: 'Referral', createdBy: 'Neha Kapoor', interviewCount: 0, resume: null });
    expect(res.body.code).toMatch(/^CAN-\d{4}-\d{5}$/);
    expect(res.body.createdAt).toMatch(/Z$/);
  });

  it('CAN-02: IDs are unique and increase', async () => {
    const codes: string[] = [];
    for (let n = 0; n < 5; n++) codes.push((await create({ email: `p${n}@example.com`, mobile: `90000000${n}${n}`, fullName: `Person ${n}` })).body.code);
    expect(new Set(codes).size).toBe(5);
    expect([...codes].sort()).toEqual(codes);
    expect(Number(codes[0].slice(-5))).toBeGreaterThan(9); // continues after the 9 demo candidates
  });

  it('CAN-03/04: reports required fields and a bad email', async () => {
    const empty = await request(app).post('/api/candidates').set(await asTa()).send({});
    expect(empty.status).toBe(400);
    expect(empty.body.details.map((d: any) => d.field)).toEqual(expect.arrayContaining(['fullName', 'email', 'mobile', 'position']));
    const bad = await create({ email: 'not-an-email' });
    expect(bad.body.details[0].field).toBe('email');
    expect((await create({ mobile: '12ab' })).status).toBe(400);
    expect((await create({ totalExperienceYears: -1 })).status).toBe(400);
    expect((await create({ fullName: ' ' })).status).toBe(400);
  });

  it('CAN-05/07: the same number in another format is a duplicate', async () => {
    await create({ mobile: '+91 98765 43210', email: 'a@example.com' });
    for (const mobile of ['9876543210', '098765-43210'.replace('0', ''), '+919876543210']) {
      const res = await create({ mobile, email: `x${Math.random()}@example.com`.replace('0.', '') });
      expect(res.status).toBe(409);
      expect(res.body.details[0]).toMatchObject({ field: 'mobile' });
      expect(res.body.message).toMatch(/Nisha Verma \(CAN-/);
    }
  });

  it('CAN-06: the same email in another case is a duplicate and names the existing candidate', async () => {
    await create();
    const res = await create({ email: 'NISHA.Verma@Example.com', mobile: '9111122233' });
    expect(res.status).toBe(409);
    expect(res.body.details[0]).toMatchObject({ field: 'email' });
    expect(res.body.message).toMatch(/already exists: Nisha Verma/);
  });

  it('rejects an unknown department', async () => {
    expect((await create({ departmentId: 9999 })).status).toBe(400);
    const dept = (db.prepare(`SELECT id FROM departments WHERE name = 'Finance'`).get() as { id: number }).id;
    expect((await create({ departmentId: dept })).body.department).toBe('Finance');
  });
});

describe('CAN-08/09: possible duplicates', () => {
  it('flags the same name or similar mobile on the profile (not blocked)', async () => {
    const res = await create({ fullName: 'aarav  mehta', email: 'other@example.com', mobile: '9000010001' }); // same name as the demo candidate; same last 7 digits? (demo 9876510001)
    expect(res.status).toBe(201);
    expect(res.body.possibleDuplicates).toHaveLength(1);
    expect(res.body.possibleDuplicates[0]).toMatchObject({ fullName: 'Aarav Mehta' });
    expect(res.body.possibleDuplicates[0].reasons).toEqual(expect.arrayContaining(['Same name']));
    const none = await create({ fullName: 'Totally Different', email: 'td@example.com', mobile: '9555555555' });
    expect(none.body.possibleDuplicates).toEqual([]);
  });

  it('lists pairs for review, dismisses a pair, and merges two records', async () => {
    const a = (await create({ fullName: 'Rahul Sen', email: 'r1@example.com', mobile: '9333344441' })).body;
    const b = (await create({ fullName: 'Rahul  Sen', email: 'r2@example.com', mobile: '9333344442' })).body;
    const ta = await asTa();
    const pairs = (await request(app).get('/api/candidates/duplicates').set(ta)).body;
    const pair = pairs.find((p: any) => p.a.id === a.id && p.b.id === b.id);
    expect(pair.reasons).toEqual(expect.arrayContaining(['Same name']));

    // give the duplicate an interview and a visit, then merge it into the first
    const diya = idOf('Diya Patel');
    db.prepare(`INSERT INTO interviews (candidate_id, round_name, scheduled_start, scheduled_end, status) VALUES (?, 'Round X', '2031-01-01T05:00:00.000Z', '2031-01-01T06:00:00.000Z', 'SCHEDULED')`).run(b.id);
    void diya;
    expect((await request(app).post(`/api/candidates/${a.id}/merge`).set(ta).send({ duplicateId: b.id })).status).toBe(403); // Admin only
    const merged = await request(app).post(`/api/candidates/${a.id}/merge`).set(await asAdmin()).send({ duplicateId: b.id });
    expect(merged.status).toBe(200);
    expect(merged.body.interviewCount).toBe(1);
    expect((await request(app).get(`/api/candidates/${b.id}`).set(ta)).status).toBe(404);
    expect(db.prepare(`SELECT COUNT(*) n FROM audit_logs WHERE action = 'MERGE'`).get()).toEqual({ n: 1 });

    // dismiss: another pair stops being flagged
    const c = (await create({ fullName: 'Meena Rao', email: 'm1@example.com', mobile: '9444455551' })).body;
    const d = (await create({ fullName: 'Meena Rao', email: 'm2@example.com', mobile: '9444455552' })).body;
    expect((await request(app).post('/api/candidates/duplicates/dismiss').set(ta).send({ candidateId: d.id, otherId: c.id })).status).toBe(204);
    const after = (await request(app).get('/api/candidates/duplicates').set(ta)).body;
    expect(after.some((p: any) => p.a.id === c.id)).toBe(false);
    expect((await request(app).get(`/api/candidates/${c.id}`).set(ta)).body.possibleDuplicates).toEqual([]);
    expect((await request(app).get('/api/candidates/duplicates').set(await asReception())).status).toBe(403);
  });
});

describe('CAN-10/11: editing', () => {
  it('saves changes and writes one audit entry per changed field', async () => {
    const c = (await create()).body;
    const res = await request(app).put(`/api/candidates/${c.id}`).set(await asTa()).send(body({ position: 'Senior Data Analyst', totalExperienceYears: 4 }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ position: 'Senior Data Analyst', totalExperienceYears: 4 });
    const log = db.prepare(`SELECT field, old_value o, new_value n FROM audit_logs WHERE entity_type='Candidate' AND entity_id = ? AND action='UPDATE' ORDER BY id`).all(String(c.id));
    expect(log).toEqual([{ field: 'position', o: 'Data Analyst', n: 'Senior Data Analyst' }, { field: 'totalExperienceYears', o: '3', n: '4' }]);
  });

  it('changing the mobile keeps the normalized copy in step, and cannot collide', async () => {
    const c = (await create()).body;
    await request(app).put(`/api/candidates/${c.id}`).set(await asTa()).send(body({ mobile: '+91 90000 99999' }));
    expect((await create({ fullName: 'Other', email: 'o@example.com', mobile: '9000099999' })).status).toBe(409);
    // an unchanged save is fine (does not collide with itself)
    expect((await request(app).put(`/api/candidates/${c.id}`).set(await asTa()).send(body({ mobile: '+91 90000 99999' }))).status).toBe(200);
  });

  it('CAN-11: cannot take another candidate\'s email or mobile', async () => {
    const c = (await create()).body;
    const clash = await request(app).put(`/api/candidates/${c.id}`).set(await asTa()).send(body({ email: 'aarav.mehta@example.com' }));
    expect(clash.status).toBe(409);
    expect((await request(app).put(`/api/candidates/${c.id}`).set(await asTa()).send(body({ mobile: '9876510001' }))).status).toBe(409);
    expect((await request(app).put('/api/candidates/99999').set(await asTa()).send(body())).status).toBe(404);
  });
});

describe('CAN-12..16: profile, history, search, filters', () => {
  it('CAN-12/13: profile with interview history in order', async () => {
    const id = idOf('Diya Patel'); // demo: two rounds
    const ta = await asTa();
    const profile = await request(app).get(`/api/candidates/${id}`).set(ta);
    expect(profile.body).toMatchObject({ fullName: 'Diya Patel', interviewCount: 2, department: 'Engineering' });
    const history = (await request(app).get(`/api/candidates/${id}/interviews`).set(ta)).body;
    expect(history.map((h: any) => h.round)).toEqual(['Technical Round 1', 'Technical Round 2']);
    expect(history[0]).toMatchObject({ status: 'IN_PROGRESS', interviewerName: 'Vikram Singh' });
    expect(history[0].start < history[1].start).toBe(true);
    expect((await request(app).get('/api/candidates/99999').set(ta)).status).toBe(404);
  });

  it('CAN-14: searches by name, email, mobile and ID', async () => {
    const ta = await asTa();
    const find = async (q: string) => (await request(app).get(`/api/candidates?q=${encodeURIComponent(q)}`).set(ta)).body.content.map((c: any) => c.fullName);
    expect(await find('aarav')).toEqual(['Aarav Mehta']);
    expect(await find('aarav.mehta@')).toEqual(['Aarav Mehta']);
    expect(await find('9876510002')).toEqual(['Diya Patel']);
    expect(await find('CAN-2026-00003')).toEqual(['Kabir Joshi']);
    expect(await find('zzzz')).toEqual([]);
  });

  it('CAN-15: filters by position, department, source and experience', async () => {
    const ta = await asTa();
    const names = async (qs: string) => (await request(app).get(`/api/candidates?${qs}&sort=fullName,asc`).set(ta)).body.content.map((c: any) => c.fullName);
    expect(await names('position=Backend')).toEqual(['Dev Malhotra', 'Diya Patel']);
    const eng = (db.prepare(`SELECT id FROM departments WHERE name = 'Engineering'`).get() as { id: number }).id;
    expect((await names(`departmentId=${eng}`)).length).toBe(5);
    expect(await names('source=Walk-in')).toEqual(['Dev Malhotra']);
    expect(await names('minExperience=6&maxExperience=7')).toEqual(['Aarav Mehta', 'Saanvi Iyer']);
    expect(await names('position=Backend&minExperience=3')).toEqual(['Diya Patel']);
  });

  it('CAN-16: paginates and sorts', async () => {
    for (let n = 0; n < 25; n++) await create({ fullName: `Bulk ${String(n).padStart(2, '0')}`, email: `bulk${n}@example.com`, mobile: `91000000${String(n).padStart(2, '0')}` });
    const ta = await asTa();
    const p2 = await request(app).get('/api/candidates?size=10&page=2&sort=fullName,desc').set(ta);
    expect(p2.body).toMatchObject({ page: 2, size: 10, totalElements: 34, totalPages: 4 });
    const names = p2.body.content.map((c: any) => c.fullName);
    expect([...names].sort().reverse()).toEqual(names);
    expect((await request(app).get('/api/candidates?size=500').set(ta)).status).toBe(400);
  });
});

describe('CAN-17..21, 25: resumes', () => {
  it('uploads, stores and downloads a PDF unchanged (CAN-17, CAN-20)', async () => {
    const id = idOf('Aarav Mehta');
    const file = pdf('hello resume');
    const up = await upload(id, file, 'Aarav CV.pdf');
    expect(up.status).toBe(200);
    expect(up.body).toMatchObject({ name: 'Aarav CV.pdf', sizeBytes: file.length, contentType: 'application/pdf' });
    expect((await request(app).get(`/api/candidates/${id}`).set(await asTa())).body.resume).toMatchObject({ name: 'Aarav CV.pdf' });
    const dl = await request(app).get(`/api/candidates/${id}/resume`).set(await asTa()).buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(dl.status).toBe(200);
    expect(Buffer.compare(dl.body, file)).toBe(0);
    expect(dl.headers['content-type']).toMatch(/application\/pdf/);
    expect(dl.headers['content-disposition']).toMatch(/^attachment/);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
  });

  it('accepts DOC and DOCX too', async () => {
    const id = idOf('Diya Patel');
    expect((await upload(id, docx(), 'cv.docx')).body.contentType).toContain('wordprocessingml');
    expect((await upload(id, doc(), 'cv.doc')).body.contentType).toBe('application/msword');
  });

  it('CAN-18: judges the content, not the name', async () => {
    const id = idOf('Aarav Mehta');
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)]);
    const res = await upload(id, exe, 'resume.pdf');
    expect(res.status).toBe(400);
    expect(res.body.details[0].field).toBe('file');
    expect((await upload(id, pdf(), 'resume.exe')).status).toBe(400); // right content, wrong extension
    expect((await upload(id, pdf(), 'resume.docx')).status).toBe(400); // extension disagrees with content
    expect((await upload(id, Buffer.alloc(0), 'resume.pdf')).status).toBe(400);
    expect((await request(app).put(`/api/candidates/${id}/resume`).set(await asTa()).send(pdf())).status).toBe(400); // no file name
    expect((await request(app).get(`/api/candidates/${id}`).set(await asTa())).body.resume).toBeNull();
  });

  it('CAN-19: rejects files over the size limit', async () => {
    const id = idOf('Aarav Mehta');
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(env.maxResumeBytes + 1024, 65)]);
    const res = await upload(id, big, 'big.pdf');
    expect(res.status).toBe(413);
    const ok = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(1024 * 1024, 65)]);
    expect((await upload(id, ok, 'ok.pdf')).status).toBe(200);
  });

  it('CAN-25: replacing a resume removes the old file and keeps one', async () => {
    const id = idOf('Aarav Mehta');
    await upload(id, pdf('one'), 'one.pdf');
    const stored1 = (db.prepare('SELECT resume_stored_name s FROM candidates WHERE id = ?').get(id) as any).s;
    await upload(id, pdf('two'), 'two.pdf');
    const stored2 = (db.prepare('SELECT resume_stored_name s FROM candidates WHERE id = ?').get(id) as any).s;
    expect(stored2).not.toBe(stored1);
    expect(fs.existsSync(path.resolve(env.uploadDir, stored1))).toBe(false);
    expect(fs.existsSync(path.resolve(env.uploadDir, stored2))).toBe(true);
    expect(fs.readdirSync(path.resolve(env.uploadDir))).toHaveLength(1);
    expect((await request(app).get(`/api/candidates/${id}`).set(await asTa())).body.resume.name).toBe('two.pdf');
  });

  it('stores files under random names and neutralises path tricks in the file name', async () => {
    const id = idOf('Aarav Mehta');
    const res = await upload(id, pdf(), '../../evil/..\\x.pdf');
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('x.pdf');
    const stored = (db.prepare('SELECT resume_stored_name s FROM candidates WHERE id = ?').get(id) as any).s;
    expect(stored).toMatch(/^[0-9a-f-]{36}\.pdf$/);
  });

  it('CAN-21: Reception cannot download; unassigned interviewers get 404; assigned ones can', async () => {
    const aarav = idOf('Aarav Mehta'); // Anita (the demo interviewer account) leads this one
    const isha = idOf('Isha Reddy'); // Meera's candidate
    await upload(aarav, pdf(), 'a.pdf');
    await upload(isha, pdf(), 'i.pdf');
    expect((await request(app).get(`/api/candidates/${aarav}/resume`).set(await asReception())).status).toBe(403);
    const me = await asInterviewer();
    expect((await request(app).get(`/api/candidates/${aarav}/resume`).set(me)).status).toBe(200);
    expect((await request(app).get(`/api/candidates/${isha}/resume`).set(me)).status).toBe(404);
    expect((await request(app).get(`/api/candidates/${aarav}/resume`)).status).toBe(401);
    expect((await request(app).put(`/api/candidates/${aarav}/resume`).set(me).set('X-File-Name', 'a.pdf').send(pdf())).status).toBe(403);
    expect((await request(app).put(`/api/candidates/${aarav}/resume`).set(await asReception()).set('X-File-Name', 'a.pdf').send(pdf())).status).toBe(403);
  });

  it('detects file types from content', () => {
    expect(detectResume(pdf())).toBe('pdf');
    expect(detectResume(docx())).toBe('docx');
    expect(detectResume(doc())).toBe('doc');
    expect(detectResume(Buffer.from('PK\x03\x04 but not a document'))).toBeNull();
    expect(detectResume(Buffer.from('<script>alert(1)</script>'))).toBeNull();
  });
});

describe('CAN-22..24: what each role can see', () => {
  const HIDDEN = ['email', 'source', 'createdBy', 'createdAt', 'departmentId', 'interviewCount', 'possibleDuplicates'];

  it('CAN-22/23: an interviewer sees only name, position, experience and resume, and only for their candidates', async () => {
    const me = await asInterviewer();
    const aarav = idOf('Aarav Mehta');
    await upload(aarav, pdf(), 'a.pdf');
    const res = await request(app).get(`/api/candidates/${aarav}`).set(me);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['code', 'fullName', 'id', 'position', 'resume', 'totalExperienceYears']);
    expect(JSON.stringify(res.body)).not.toMatch(/example\.com|98765/);
    const list = await request(app).get('/api/candidates?size=50').set(me);
    expect(list.body.content.map((c: any) => c.fullName).sort()).toEqual(['Aarav Mehta', 'Diya Patel', 'Kabir Joshi', 'Saanvi Iyer']);
    for (const c of list.body.content) for (const k of [...HIDDEN, 'mobile']) expect(c).not.toHaveProperty(k);
    expect((await request(app).get(`/api/candidates/${idOf('Isha Reddy')}`).set(me)).status).toBe(404);
    // hidden fields cannot be probed through search either
    expect((await request(app).get('/api/candidates?q=aarav.mehta@example.com').set(me)).body.totalElements).toBe(0);
    expect((await request(app).get('/api/candidates?q=9876510001').set(me)).body.totalElements).toBe(0);
    expect((await request(app).get('/api/candidates?source=Referral').set(me)).body.totalElements).toBe(4); // filter ignored, not a probe
  });

  it('an interviewer sees only their own rounds in the history, and cannot change anything', async () => {
    const me = await asInterviewer();
    const diya = idOf('Diya Patel'); // round 1: Vikram lead, Anita panel; round 2: Anita lead (tomorrow)
    const history = (await request(app).get(`/api/candidates/${diya}/interviews`).set(me)).body;
    expect(history).toHaveLength(2);
    expect((await request(app).post('/api/candidates').set(me).send(body())).status).toBe(403);
    expect((await request(app).put(`/api/candidates/${diya}`).set(me).send(body())).status).toBe(403);
    expect((await request(app).get('/api/candidates/duplicates').set(me)).status).toBe(403);
  });

  it('CAN-24: Reception gets only the fields check-in needs', async () => {
    const rec = await asReception();
    const res = await request(app).get('/api/candidates?q=isha').set(rec);
    expect(res.body.content).toHaveLength(1);
    expect(Object.keys(res.body.content[0]).sort()).toEqual(['code', 'department', 'fullName', 'id', 'mobile', 'position']);
    const one = await request(app).get(`/api/candidates/${res.body.content[0].id}`).set(rec);
    expect(Object.keys(one.body).sort()).toEqual(['code', 'department', 'fullName', 'id', 'mobile', 'position']);
    expect((await request(app).get('/api/candidates?q=isha.reddy@example.com').set(rec)).body.totalElements).toBe(0);
    expect((await request(app).get(`/api/candidates/${res.body.content[0].id}/interviews`).set(rec)).status).toBe(403);
    expect((await request(app).post('/api/candidates').set(rec).send(body())).status).toBe(403);
    expect((await request(app).get('/api/candidates')).status).toBe(401);
  });

  it('Admin and TA see everything, and the first list is sorted by name', async () => {
    const list = await request(app).get('/api/candidates?size=50').set(await asAdmin());
    expect(list.body.content[0]).toMatchObject({ fullName: 'Aarav Mehta', email: 'aarav.mehta@example.com', source: 'LinkedIn', createdBy: 'Neha Kapoor' });
  });
});
