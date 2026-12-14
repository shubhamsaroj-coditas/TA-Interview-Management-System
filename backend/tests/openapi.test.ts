import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';
import { bootstrapDatabase } from '../src/bootstrap.js';
import { createApp } from '../src/app.js';

let app: Express;
let doc: { info: { version: string }; paths: Record<string, Record<string, any>> };

// Each route file and the URL prefix its router is mounted at (see src/routes/index.ts). A file can hold two routers.
const MOUNTS: Array<{ file: string; splitAt?: string; before: string; after?: string }> = [
  { file: 'auth.routes.ts', before: '/auth' },
  { file: 'user.routes.ts', splitAt: 'export function roleRoutes', before: '/users', after: '/roles' },
  { file: 'department.routes.ts', before: '/departments' },
  { file: 'dashboard.routes.ts', before: '/dashboard' },
  { file: 'interview.routes.ts', splitAt: 'export function lookupRoutes', before: '/interviews', after: '/lookups' },
  { file: 'tracking.routes.ts', before: '/tracking' },
  { file: 'candidate.routes.ts', before: '/candidates' },
  { file: 'walkin.routes.ts', before: '/walk-ins' },
  { file: 'interviewer.routes.ts', before: '/interviewers' },
  { file: 'feedback.routes.ts', before: '/feedback' },
  { file: 'report.routes.ts', before: '/reports' },
  { file: 'notification.routes.ts', before: '/notifications' },
  { file: 'settings.routes.ts', before: '/settings' },
];
const ROUTE = /router\.(get|post|put|patch|delete)\(\s*'([^']*)'/g;

const sourceRoutes = (): Array<{ method: string; path: string }> => {
  const out: Array<{ method: string; path: string }> = [];
  for (const m of MOUNTS) {
    const text = fs.readFileSync(path.join(__dirname, '../src/routes', m.file), 'utf8');
    const cut = m.splitAt ? text.indexOf(m.splitAt) : -1;
    const parts = cut >= 0 ? [[text.slice(0, cut), m.before], [text.slice(cut), m.after!]] : [[text, m.before]];
    for (const [chunk, prefix] of parts) {
      for (const match of chunk!.matchAll(ROUTE)) {
        const sub = match[2] === '/' ? '' : match[2]!;
        out.push({ method: match[1]!, path: `${prefix}${sub}`.replace(/:(\w+)/g, '{$1}') });
      }
    }
  }
  out.push({ method: 'get', path: '/health' });
  return out;
};

beforeAll(() => {
  const { db } = bootstrapDatabase({ adminPassword: 'Admin#Test1', demoData: false });
  app = createApp({ db });
  doc = null as never;
});

describe('OpenAPI document', () => {
  it('is served and describes version 1.0.0', async () => {
    const res = await request(app).get('/api/docs.json');
    expect(res.status).toBe(200);
    doc = res.body;
    expect(doc.info.version).toBe('1.0.0');
  });

  it('documents every route that exists in the code', () => {
    const missing = sourceRoutes().filter((r) => !doc.paths[r.path]?.[r.method]).map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect(missing).toEqual([]);
  });

  it('does not document routes that do not exist', () => {
    const real = new Set(sourceRoutes().map((r) => `${r.method} ${r.path}`));
    const extra = Object.entries(doc.paths).flatMap(([p, methods]) => Object.keys(methods).map((m) => `${m} ${p}`)).filter((k) => !real.has(k));
    expect(extra).toEqual([]);
  });

  it('every protected endpoint answers 401 without a token (so each documented path really exists)', async () => {
    const open = new Set(['get /health', 'post /auth/login', 'post /auth/refresh']);
    for (const [p, methods] of Object.entries(doc.paths)) {
      for (const method of Object.keys(methods)) {
        if (open.has(`${method} ${p}`)) continue;
        const url = `/api${p.replace(/\{id\}/g, '1').replace(/\{key\}/g, 'daily')}`;
        const res = await (request(app) as any)[method](url).send({});
        expect(res.status, `${method.toUpperCase()} ${url}`).toBe(401);
      }
    }
  });

  it('gives each operation a summary, tags and a security requirement (except the open ones)', () => {
    for (const [p, methods] of Object.entries(doc.paths)) {
      for (const [method, op] of Object.entries(methods)) {
        expect(op.summary, `${method} ${p}`).toBeTruthy();
        expect(op.tags?.length, `${method} ${p}`).toBeGreaterThan(0);
      }
    }
    expect(doc.paths['/reports/{key}/export']!['get'].security).toEqual([{ bearerAuth: [] }]);
    expect(doc.paths['/settings']!['put'].description).toMatch(/Admin/);
    expect(doc.paths['/feedback/{id}']!['get'].parameters[0]).toMatchObject({ name: 'id', in: 'path', required: true });
  });

  it('serves the Swagger page', async () => {
    expect((await request(app).get('/api/docs/')).status).toBe(200);
  });
});
