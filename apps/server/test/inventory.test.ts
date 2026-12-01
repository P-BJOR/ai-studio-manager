import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AssetPage, DepartmentRule, InventorySummary, Note, Project, Snapshot } from '@asm/shared';
import { buildApp, type AppDeps } from '../src/app.ts';
import { DEFAULT_PATH_RULES } from '../src/projector/departments.ts';
import { isSensitiveName, scanProject } from '../src/scanner/scanner.ts';
import { demoInventory, ScanService } from '../src/scanner/service.ts';
import { setup } from './helpers.ts';

const PORT = 47821;
const HOST = `127.0.0.1:${PORT}`;
const temp: string[] = [];
afterEach(() => {
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A small Unity-like project on disk. */
function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'asm-proj-'));
  temp.push(root);
  const files: Record<string, string | Buffer> = {
    'Assets/Characters/Hero/Hero.fbx': 'fbx',
    'Assets/Characters/Hero/Hero.fbx.meta': 'meta',
    'Assets/Scripts/Player.cs': 'class Player {}',
    'Assets/UI/Icons/coin.png': Buffer.from('89504e470d0a1a0a', 'hex'),
    'Assets/Art/Knights/Knight.blend': 'blend',
    'Docs/Design.md': '# design',
    'Library/cache.bin': 'ignored',
    'node_modules/x/index.js': 'ignored',
    '.env': 'SECRET=1',
    'Assets/aws_credentials.json': '{}',
    'Keys/server.pem': 'pem',
  };
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(join(root, rel, '..'), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

describe('read-only scanner (V0.4)', () => {
  it('lists project files with sizes and departments, skipping caches, .meta files and credentials', async () => {
    const root = fixture();
    const res = await scanProject('p1', root, { rules: DEFAULT_PATH_RULES });
    const paths = res.assets.map((a) => a.path).sort();
    expect(paths).toEqual(['Assets/Art/Knights/Knight.blend', 'Assets/Characters/Hero/Hero.fbx', 'Assets/Scripts/Player.cs', 'Assets/UI/Icons/coin.png', 'Docs/Design.md']);
    const by = Object.fromEntries(res.assets.map((a) => [a.path, a]));
    expect(by['Assets/Characters/Hero/Hero.fbx']).toMatchObject({ kind: 'mesh', departmentId: 'characters', provenance: 'observed', size: 3 });
    expect(by['Assets/UI/Icons/coin.png']!.departmentId).toBe('ui');
    expect(by['Assets/Scripts/Player.cs']).toMatchObject({ kind: 'script', departmentId: 'gameplay' });
    expect(by['Docs/Design.md']).toMatchObject({ kind: 'doc', departmentId: 'hq' });
    expect(res.files).toBe(5);
  });

  it('stops at the file limit and says so', async () => {
    const res = await scanProject('p1', fixture(), { rules: DEFAULT_PATH_RULES, maxFiles: 2 });
    expect(res.files).toBe(2);
    expect(res.truncated).toBe(true);
  });

  it('recognises credential file names', () => {
    for (const n of ['.env', '.env.local', 'prod.env', 'id_rsa', 'server.pem', 'my.key', 'client_secret.json', 'token.txt', '.npmrc']) {
      expect(isSensitiveName(n), n).toBe(true);
    }
    for (const n of ['Hero.fbx', 'README.md', 'Tokenizer.cs'.replace('Token', 'Lex')]) expect(isSensitiveName(n), n).toBe(false);
  });

  it('generates a labelled, deterministic demo inventory', () => {
    const p: Project = { id: 'demo-x', name: 'X', rootPath: 'demo://x', citySeed: 7, createdAt: 0, isDemo: true };
    const a = demoInventory(p, 1000);
    expect(a.length).toBeGreaterThan(100);
    expect(a.every((x) => x.provenance === 'demo')).toBe(true);
    expect(demoInventory(p, 1000)).toEqual(a);
  });
});

async function makeApp() {
  const base = setup();
  const pushed: unknown[] = [];
  const scanner = new ScanService(base.repo, base.projector, (d) => {
    pushed.push(...d);
    base.hub.push(d);
  });
  const deps: AppDeps = {
    config: { port: PORT, devOrigins: [], webDistDir: join(tmpdir(), 'asm-no-dist') },
    token: 'a'.repeat(64),
    ...base,
    scanner,
  };
  const app = await buildApp(deps);
  return { app, scanner, pushed, ...base };
}

async function register(app: Awaited<ReturnType<typeof makeApp>>['app'], rootPath: string): Promise<Project> {
  const res = await app.inject({ method: 'POST', url: '/api/projects', headers: { host: HOST }, payload: { rootPath, name: 'Game' } });
  expect(res.statusCode).toBe(201);
  return res.json() as Project;
}

describe('inventory API (V0.4)', () => {
  it('scans a newly registered project and reports it in the snapshot and the asset list', async () => {
    const { app, scanner, repo } = await makeApp();
    const p = await register(app, fixture());
    await scanner.scan(p); // waits for the scan the registration started (or runs it)
    const snap = (await app.inject({ method: 'GET', url: '/api/snapshot', headers: { host: HOST } })).json() as Snapshot;
    const inv = snap.inventories.find((x) => x.projectId === p.id) as InventorySummary;
    expect(inv).toMatchObject({ files: 5, scanning: false, provenance: 'observed' });
    expect(inv.byDepartment.characters?.files).toBe(1);
    const page = (await app.inject({ method: 'GET', url: `/api/projects/${p.id}/assets?department=characters`, headers: { host: HOST } })).json() as AssetPage;
    expect(page.assets.map((a) => a.path)).toEqual(['Assets/Characters/Hero/Hero.fbx']);
    const search = (await app.inject({ method: 'GET', url: `/api/projects/${p.id}/assets?q=player`, headers: { host: HOST } })).json() as AssetPage;
    expect(search.total).toBe(1);
    expect(repo.allAssets(p.id).some((a) => a.path.includes('.env'))).toBe(false);
  });

  it('previews only inventoried media files inside the project', async () => {
    const { app, scanner } = await makeApp();
    const p = await register(app, fixture());
    await scanner.scan(p);
    const get = (path: string) => app.inject({ method: 'GET', url: `/api/projects/${p.id}/file?path=${encodeURIComponent(path)}`, headers: { host: HOST } });
    const png = await get('Assets/UI/Icons/coin.png');
    expect(png.statusCode).toBe(200);
    expect(png.headers['content-type']).toBe('image/png');
    expect(png.headers['x-content-type-options']).toBe('nosniff');
    expect((await get('Assets/Scripts/Player.cs')).statusCode).toBe(415);
    expect((await get('.env')).statusCode).toBe(404);
    expect((await get('../outside.png')).statusCode).toBe(404);
    expect((await get('Assets/UI/Icons/../../../x.png')).statusCode).toBe(404);
    expect((await get('Library/cache.bin')).statusCode).toBe(404);
  });

  it('applies per-project rules to the inventory and to new activities, and explains a path', async () => {
    const { app, scanner, repo, projector } = await makeApp();
    const p = await register(app, fixture());
    // Custom path rules belong to the classic game rooms; registered studios follow their folders (ADR-038).
    repo.setLayout(p.id, null);
    projector.reloadProjects();
    await scanner.scan(p);
    expect(repo.getAsset(p.id, 'Assets/Art/Knights/Knight.blend')!.departmentId).toBe('warehouse');

    const bad = await app.inject({ method: 'PUT', url: `/api/projects/${p.id}/rules`, headers: { host: HOST }, payload: { rules: [{ pattern: '../**', departmentId: 'characters' }] } });
    expect(bad.statusCode).toBe(400);
    const put = await app.inject({
      method: 'PUT',
      url: `/api/projects/${p.id}/rules`,
      headers: { host: HOST },
      payload: { rules: [{ pattern: 'Assets/Art/Knights/**', departmentId: 'characters' }] },
    });
    expect(put.statusCode).toBe(200);
    const rules = put.json() as DepartmentRule[];
    expect(rules).toHaveLength(1);
    expect(repo.getAsset(p.id, 'Assets/Art/Knights/Knight.blend')!.departmentId).toBe('characters');
    expect(projector.rulesFor(p.id)[0]!.globs).toEqual(['Assets/Art/Knights/**']);

    const test = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/rules/test`, headers: { host: HOST }, payload: { path: 'assets/art/knights/x.fbx' } });
    expect(test.json()).toMatchObject({ departmentId: 'characters', source: 'project', ruleId: rules[0]!.id });
    const draft = await app.inject({
      method: 'POST',
      url: `/api/projects/${p.id}/rules/test`,
      headers: { host: HOST },
      payload: { path: 'Assets/Art/Knights/x.fbx', rules: [] },
    });
    expect(draft.json()).toMatchObject({ departmentId: 'warehouse', source: 'default' });
  });

  it('finishes demo scans and can scan again', async () => {
    const { scanner, repo } = await makeApp();
    const p: Project = { id: 'demo-q', name: 'Q (Demo)', rootPath: 'demo://q', citySeed: 3, createdAt: 0, isDemo: true };
    repo.insertProject(p);
    await scanner.scan(p);
    expect(scanner.isScanning(p.id)).toBe(false);
    expect(repo.inventorySummary(p.id)).toMatchObject({ scanning: false, provenance: 'demo' });
    const first = repo.inventorySummary(p.id)!.scannedAt;
    await new Promise((r) => setTimeout(r, 5));
    await scanner.scan(p);
    expect(repo.inventorySummary(p.id)!.scannedAt).toBeGreaterThan(first!);
  });

  it('creates, updates and deletes Director notes', async () => {
    const { app, repo } = await makeApp();
    const created = await app.inject({ method: 'POST', url: '/api/notes', headers: { host: HOST }, payload: { text: '  Review the harbour lighting  ', departmentId: 'environment' } });
    expect(created.statusCode).toBe(201);
    const note = created.json() as Note;
    expect(note).toMatchObject({ text: 'Review the harbour lighting', status: 'open', projectId: null, departmentId: 'environment' });
    expect((await app.inject({ method: 'POST', url: '/api/notes', headers: { host: HOST }, payload: { text: '' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/notes', headers: { host: HOST }, payload: { text: 'x', projectId: 'nope' } })).statusCode).toBe(400);
    const done = await app.inject({ method: 'PATCH', url: `/api/notes/${note.id}`, headers: { host: HOST }, payload: { status: 'done' } });
    expect((done.json() as Note).status).toBe('done');
    expect((await app.inject({ method: 'DELETE', url: `/api/notes/${note.id}`, headers: { host: HOST } })).statusCode).toBe(204);
    expect(repo.listNotes()).toEqual([]);
  });

  it('removes inventory, rules and notes with the project', async () => {
    const { app, scanner, repo } = await makeApp();
    const p = await register(app, fixture());
    await scanner.scan(p);
    await app.inject({ method: 'PUT', url: `/api/projects/${p.id}/rules`, headers: { host: HOST }, payload: { rules: [{ pattern: 'docs/**', departmentId: 'lore' }] } });
    await app.inject({ method: 'POST', url: '/api/notes', headers: { host: HOST }, payload: { text: 'n', projectId: p.id } });
    expect((await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}`, headers: { host: HOST } })).statusCode).toBe(204);
    expect(repo.allAssets(p.id)).toEqual([]);
    expect(repo.rulesForProject(p.id)).toEqual([]);
    expect(repo.listNotes()).toEqual([]);
    expect(repo.inventorySummary(p.id)).toBeNull();
  });
});
