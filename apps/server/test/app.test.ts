import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../src/app.ts';
import { DemoSimulator } from '../src/demo/simulator.ts';
import { drainSpool } from '../src/ingest/spool.ts';
import { RegistryWatcher } from '../src/registry/watcher.ts';
import { sanitize } from '../../../packages/monitor-plugin/scripts/lib.mjs';
import { ev, setup } from './helpers.ts';

const PORT = 47821;
const HOST = `127.0.0.1:${PORT}`;
const TOKEN = 'a'.repeat(64);
const temp: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'asm-srv-'));
  temp.push(d);
  return d;
}
afterEach(() => {
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function makeApp(dbPath = ':memory:', extra: Partial<AppDeps> = {}) {
  const base = setup(dbPath);
  const deps: AppDeps = {
    config: { port: PORT, devOrigins: ['http://127.0.0.1:5173'], webDistDir: join(tempDir(), 'no-dist') },
    token: TOKEN,
    ...base,
    ...extra,
  };
  const app = await buildApp(deps);
  return { app, ...base, deps };
}

describe('ingest security (A11)', () => {
  it('rejects requests without a valid token', async () => {
    const { app } = await makeApp();
    const body = ev('Stop');
    const none = await app.inject({ method: 'POST', url: '/ingest', headers: { host: HOST }, payload: body });
    expect(none.statusCode).toBe(401);
    const wrong = await app.inject({ method: 'POST', url: '/ingest', headers: { host: HOST, 'x-asm-token': 'b'.repeat(64) }, payload: body });
    expect(wrong.statusCode).toBe(401);
    const ok = await app.inject({ method: 'POST', url: '/ingest', headers: { host: HOST, 'x-asm-token': TOKEN }, payload: body });
    expect(ok.statusCode).toBe(204);
  });

  it('rejects unknown fields (content smuggling)', async () => {
    const { app } = await makeApp();
    const res = await app.inject({
      method: 'POST',
      url: '/ingest',
      headers: { host: HOST, 'x-asm-token': TOKEN },
      payload: { ...ev('UserPromptSubmit'), prompt: 'secret text' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects foreign hosts and origins (DNS rebinding, cross-site)', async () => {
    const { app } = await makeApp();
    expect((await app.inject({ method: 'GET', url: '/api/health', headers: { host: 'evil.example:47821' } })).statusCode).toBe(421);
    expect((await app.inject({ method: 'GET', url: '/api/health', headers: { host: HOST, origin: 'https://evil.example' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/health', headers: { host: HOST, origin: 'http://127.0.0.1:5173' } })).statusCode).toBe(200);
  });
});

describe('snapshot', () => {
  it('reflects ingested events', async () => {
    const { app } = await makeApp();
    for (const e of [ev('SessionStart'), ev('PreToolUse', { toolName: 'Read', toolUseId: 'r', target: 'C:\\Games\\Neon\\x.cs' })]) {
      await app.inject({ method: 'POST', url: '/ingest', headers: { host: HOST, 'x-asm-token': TOKEN }, payload: e });
    }
    const snap = (await app.inject({ method: 'GET', url: '/api/snapshot', headers: { host: HOST } })).json();
    expect(snap.sessions).toHaveLength(1);
    expect(snap.agents[0]).toMatchObject({ state: 'working', currentTool: 'Read', provenance: 'observed' });
    expect(snap.events).toHaveLength(2);
  });
});

describe('project registration (A12)', () => {
  it('registers a folder without touching it and remaps sessions', async () => {
    const { app, repo, projector } = await makeApp();
    const projectDir = tempDir();
    mkdirSync(join(projectDir, 'Assets'));
    writeFileSync(join(projectDir, 'Assets', 'a.cs'), 'x');
    const snapshotTree = () =>
      readdirSync(projectDir, { recursive: true, withFileTypes: false })
        .map((f) => `${f}:${statSync(join(projectDir, String(f))).mtimeMs}`)
        .sort()
        .join('|');
    const before = snapshotTree();
    const beforeRootMtime = statSync(projectDir).mtimeMs;

    projector.apply(ev('SessionStart', { cwd: projectDir }), 'hook');
    const res = await app.inject({ method: 'POST', url: '/api/projects', headers: { host: HOST }, payload: { rootPath: projectDir, name: 'Test' } });
    expect(res.statusCode).toBe(201);
    expect(repo.getSession('sess-A')?.projectId).toBe(res.json().id);

    expect(snapshotTree()).toBe(before);
    expect(statSync(projectDir).mtimeMs).toBe(beforeRootMtime);
  });

  it('rejects relative and missing paths and duplicates', async () => {
    const { app } = await makeApp();
    const dir = tempDir();
    const post = (rootPath: string) => app.inject({ method: 'POST', url: '/api/projects', headers: { host: HOST }, payload: { rootPath } });
    expect((await post('relative/path')).statusCode).toBe(400);
    expect((await post(join(dir, 'missing'))).statusCode).toBe(400);
    expect((await post(dir)).statusCode).toBe(201);
    expect((await post(dir.toUpperCase())).statusCode).toBe(409);
  });
});

describe('spool replay (A7)', () => {
  it('ingests spooled events once, even if replayed', () => {
    const { repo, projector } = setup();
    const dir = tempDir();
    const spool = join(dir, 'spool.jsonl');
    const events = [ev('SessionStart'), ev('PreToolUse', { toolName: 'Read', toolUseId: 's1' }), ev('Stop')];
    writeFileSync(spool, events.map((e) => JSON.stringify(e)).join('\n') + '\nnot json\n');
    const r1 = drainSpool(spool, (e) => projector.apply(e, 'hook'));
    expect(r1).toEqual({ ingested: 3, rejected: 1 });
    // simulate a crash-leftover copy of the same events
    writeFileSync(join(dir, 'spool.draining-1.jsonl'), events.map((e) => JSON.stringify(e)).join('\n'));
    drainSpool(spool, (e) => projector.apply(e, 'hook'));
    expect(repo.eventCount()).toBe(3);
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe('privacy end-to-end (A8)', () => {
  it('stores no prompt, response, output or command text', async () => {
    const dir = tempDir();
    const dbPath = join(dir, 'asm.db');
    const { app, repo } = await makeApp(dbPath);
    const CANARY = 'ZEBRA_CANARY_91';
    const raws = [
      { hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: 'C:/g', prompt: `do ${CANARY}` },
      { hook_event_name: 'PreToolUse', session_id: 's', cwd: 'C:/g', tool_name: 'Bash', tool_use_id: 'b', tool_input: { command: `deploy --key ${CANARY}` } },
      { hook_event_name: 'PostToolUse', session_id: 's', cwd: 'C:/g', tool_name: 'Write', tool_use_id: 'w', tool_input: { file_path: 'C:/g/a.cs', content: CANARY }, tool_response: CANARY },
      { hook_event_name: 'Stop', session_id: 's', cwd: 'C:/g', last_assistant_message: CANARY },
      { hook_event_name: 'Notification', session_id: 's', cwd: 'C:/g', message: CANARY, title: CANARY, notification_type: 'idle_prompt' },
    ];
    for (const raw of raws) {
      const res = await app.inject({ method: 'POST', url: '/ingest', headers: { host: HOST, 'x-asm-token': TOKEN }, payload: sanitize(raw)! });
      expect(res.statusCode).toBe(204);
    }
    repo.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const bytes = readdirSync(dir)
      .map((f) => readFileSync(join(dir, f)).toString('latin1'))
      .join('');
    expect(bytes).not.toContain(CANARY);
    expect(repo.eventCount()).toBe(5);
    repo.db.close();
  });
});

describe('demo mode (A9)', () => {
  it('generates only demo-labelled data and clears it completely', async () => {
    const { repo, projector, hub } = setup();
    const demo = new DemoSimulator(repo, projector, (d) => hub.push(d));
    demo.start(60_000);
    for (let i = 0; i < 40; i++) demo.tick();
    demo.stop();
    expect(repo.listProjects()).toHaveLength(1);
    const sessions = repo.allSessions();
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((s) => s.provenance === 'demo' && s.projectId === 'demo-neon-harbor')).toBe(true);
    expect(repo.recentActivities(500).every((a) => a.provenance === 'demo')).toBe(true);
    demo.clear();
    expect(repo.allSessions()).toHaveLength(0);
    expect(repo.eventCount()).toBe(0);
    expect(repo.listProjects()).toHaveLength(0);
  });
});

describe('large demo (B5 load)', () => {
  it('creates three demo cities with about 15 sessions, all labelled demo', () => {
    const { repo, projector, hub } = setup();
    const demo = new DemoSimulator(repo, projector, (d) => hub.push(d));
    demo.start(60_000, 'large');
    for (let i = 0; i < 60; i++) demo.tick();
    expect(repo.listProjects().map((p) => p.id).sort()).toEqual(['demo-neon-harbor', 'demo-rust-belt', 'demo-sky-docks']);
    const sessions = repo.allSessions();
    expect(sessions).toHaveLength(15);
    expect(new Set(sessions.map((s) => s.projectId)).size).toBe(3);
    expect(sessions.every((s) => s.provenance === 'demo')).toBe(true);
    demo.clear();
    expect(repo.listProjects()).toHaveLength(0);
  });
});

describe('registry watcher', () => {
  it('creates inferred sessions from live registry entries and ends vanished ones', () => {
    const { repo, projector } = setup();
    const dir = tempDir();
    writeFileSync(join(dir, '111.json'), JSON.stringify({ pid: 111, sessionId: 'reg-1', cwd: 'C:\\Games\\Neon', entrypoint: 'claude-desktop', name: 'Build HUD', status: 'busy', messagingSocketPath: 'secret-pipe' }));
    writeFileSync(join(dir, '222.json'), JSON.stringify({ pid: 222, sessionId: 'reg-dead', status: 'idle' }));
    writeFileSync(join(dir, '333.json'), '{ corrupt');
    const alive = new Set([111]);
    const watcher = new RegistryWatcher({ repo, projector, dir, staleAfterMs: 600_000, alive: (pid) => alive.has(pid) });
    watcher.poll();
    expect(watcher).toMatchObject({ available: true, liveSessions: 1 });
    expect(repo.getSession('reg-1')).toMatchObject({ provenance: 'inferred', entrypoint: 'claude-desktop', name: 'Build HUD', registryStatus: 'busy' });
    expect(repo.getAgent('reg-1')).toMatchObject({ state: 'working', stateProvenance: 'inferred' });
    expect(repo.getSession('reg-dead')).toBeUndefined();
    expect(JSON.stringify(repo.allSessions())).not.toContain('secret-pipe');

    alive.clear();
    watcher.poll();
    expect(repo.getSession('reg-1')?.endedAt).not.toBeNull();
    expect(repo.getAgent('reg-1')?.state).toBe('offline');
  });

  it('degrades gracefully when the registry folder is missing', () => {
    const { repo, projector } = setup();
    const watcher = new RegistryWatcher({ repo, projector, dir: join(tempDir(), 'none'), staleAfterMs: 600_000 });
    expect(watcher.poll()).toEqual([]);
    expect(watcher.available).toBe(false);
  });
});
