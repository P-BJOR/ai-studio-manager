import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { ensureLayouts } from '../src/layouts.ts';
import { autoLayout, listFolders } from '../src/scanner/layout.ts';
import { classifyDepartment, layoutRules } from '../src/projector/departments.ts';
import { ev, setup } from './helpers.ts';

const HOST = '127.0.0.1:47821';
const temp: string[] = [];
afterEach(() => {
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A project folder with the given files (paths relative, contents "x"). */
function project(files: string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'asm-rooms-'));
  temp.push(root);
  for (const f of files) {
    const p = join(root, f);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, 'x');
  }
  return root;
}

describe('rooms from folders (ADR-038)', () => {
  it('makes one room per main folder of any kind of project, split over the two arms', async () => {
    const root = project(['Invoices/a.pdf', 'Contracts/b.pdf', 'Plans/c.dwg', 'Budget/d.xlsx', 'Photos/e.jpg', '.git/config', 'node_modules/x/y.js', 'README.md']);
    const layout = await autoLayout(root);
    const labels = [...layout.west, ...layout.east].map((r) => r.label);
    expect(labels.sort()).toEqual(['Budget', 'Contracts', 'Invoices', 'Photos', 'Plans']);
    expect(layout.west).toHaveLength(3);
    expect(layout.east).toHaveLength(2);
    expect(new Set([...layout.west, ...layout.east].map((r) => r.id)).size).toBe(5);
  });

  it('looks inside a lone main folder such as a Unity project Assets folder', async () => {
    const root = project(['Assets/Art/a.png', 'Assets/Scripts/b.cs', 'Assets/Audio/c.wav', 'Assets/Scenes/d.unity', 'Packages/manifest.json', 'ProjectSettings/x.asset']);
    const layout = await autoLayout(root);
    expect([...layout.west, ...layout.east].map((r) => r.folder).sort()).toEqual(['Assets/Art', 'Assets/Audio', 'Assets/Scenes', 'Assets/Scripts']);
  });

  it('never makes more than twelve rooms and keeps the folders with the most files', async () => {
    const files = Array.from({ length: 15 }, (_, i) => `f${String(i).padStart(2, '0')}/a.txt`);
    files.push('f14/b.txt', 'f14/c.txt', 'f13/b.txt');
    const layout = await autoLayout(project(files));
    const folders = [...layout.west, ...layout.east].map((r) => r.folder);
    expect(folders).toHaveLength(12);
    expect(folders).toContain('f14');
    expect(folders).toContain('f13');
  });

  it('lists folders for the picker without caches and hidden folders', async () => {
    const root = project(['a/b/c/d/x.txt', 'a/b/y.txt', 'z/w.txt', '.hidden/x.txt', 'node_modules/p/q.js']);
    expect(await listFolders(root)).toEqual(['a', 'a/b', 'a/b/c', 'z']);
  });

  it('classifies by folder only: deeper folders first, everything else goes to headquarters', () => {
    const layout = {
      west: [{ id: 'props', label: 'Art', folder: 'Assets/Art' }, { id: 'ui', label: 'Heroes', folder: 'Assets/Art/Heroes' }],
      east: [{ id: 'qa', label: 'Docs', folder: 'docs' }],
    } as const;
    const rules = layoutRules({ west: [...layout.west], east: [...layout.east] });
    const room = (target: string, extra = {}) => classifyDepartment({ toolName: 'Read', target, projectRoot: 'C:/p', strict: true, ...extra }, rules);
    expect(room('C:/p/Assets/Art/Heroes/hero.png')).toBe('ui');
    expect(room('C:/p/assets/art/tree.png')).toBe('props');
    expect(room('C:/p/docs/plan.md')).toBe('qa');
    expect(room('C:/p/README.md')).toBe('hq');
    // game heuristics do not apply: a test file or a tester subagent does not move work to a QA room
    expect(room('C:/p/src/app.test.ts', { agentType: 'qa-reviewer', commandHead: 'vitest' })).toBe('hq');
  });

  it('gives registered projects without a layout one at startup, and leaves demo projects classic', async () => {
    const { repo, projector } = setup();
    const root = project(['One/a.txt', 'Two/b.txt']);
    repo.insertProject({ id: 'real', name: 'Real', rootPath: root, citySeed: 1, createdAt: 1, isDemo: false });
    repo.insertProject({ id: 'demo', name: 'Demo', rootPath: 'demo://x', citySeed: 2, createdAt: 2, isDemo: true });
    expect(await ensureLayouts(repo, projector)).toBe(1);
    const layout = repo.getProject('real')!.layout!;
    expect(layout.west.length + layout.east.length).toBe(2);
    expect(repo.getProject('demo')!.layout ?? null).toBeNull();
    // activity in a linked folder is placed in its room
    projector.apply(ev('PreToolUse', { sessionId: 's1', cwd: root, toolName: 'Edit', toolUseId: 't1', target: join(root, 'Two', 'b.txt') }), 'hook');
    const room = [...layout.west, ...layout.east].find((r) => r.folder === 'Two')!;
    expect(repo.listAgentsForSessions(['s1'])[0]?.departmentId).toBe(room.id);
  });
});

describe('room layout API (ADR-038)', () => {
  async function app() {
    const base = setup();
    const server = await buildApp({ config: { port: 47821, devOrigins: [], webDistDir: join(tmpdir(), 'none') }, token: 'a'.repeat(64), ...base });
    return { server, ...base };
  }
  const call = (server: Awaited<ReturnType<typeof app>>['server'], method: 'GET' | 'PUT' | 'POST', url: string, payload?: unknown) =>
    server.inject({ method, url, headers: { host: HOST, origin: `http://${HOST}` }, payload: payload as object });

  it('registers a project with rooms from its folders, saves a changed layout and refuses bad folders', async () => {
    const { server, repo } = await app();
    const root = project(['Alpha/a.txt', 'Beta/b.txt', 'Beta/Sub/c.txt']);
    const created = await call(server, 'POST', '/api/projects', { rootPath: root, name: 'Mixed' });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;
    expect(created.json().layout.west.length + created.json().layout.east.length).toBe(2);

    expect((await call(server, 'GET', `/api/projects/${id}/folders`)).json()).toEqual(['Alpha', 'Beta', 'Beta/Sub']);

    const next = { west: [{ id: 'props', label: 'Sub work', folder: 'Beta/Sub' }], east: [{ id: 'qa', label: 'Alpha', folder: 'Alpha' }, { id: 'ui', label: 'Beta', folder: 'Beta' }] };
    const ok = await call(server, 'PUT', `/api/projects/${id}/layout`, next);
    expect(ok.statusCode).toBe(200);
    expect(repo.getProject(id)!.layout).toEqual(next);

    expect((await call(server, 'PUT', `/api/projects/${id}/layout`, { west: [{ id: 'props', label: 'X', folder: '../outside' }], east: [] })).statusCode).toBe(400);
    expect((await call(server, 'PUT', `/api/projects/${id}/layout`, { west: [{ id: 'props', label: 'X', folder: 'Missing' }], east: [] })).statusCode).toBe(400);
    expect((await call(server, 'PUT', `/api/projects/${id}/layout`, { west: [{ id: 'props', label: 'A', folder: null }], east: [{ id: 'props', label: 'B', folder: null }] })).statusCode).toBe(400);
    expect(repo.getProject(id)!.layout).toEqual(next);

    const auto = await call(server, 'POST', `/api/projects/${id}/layout/auto`);
    expect(auto.statusCode).toBe(200);
    const after = repo.getProject(id)!.layout!;
    expect(after.west.length + after.east.length).toBe(2);
  });
});
