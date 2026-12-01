import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { monitorStatus, MONITOR_PLUGIN_ID, registerSettingsRoutes } from '../src/settings.ts';
import Fastify from 'fastify';
import { setup } from './helpers.ts';

const HOST = '127.0.0.1:47821';
const temp: string[] = [];
afterEach(() => {
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});
function dir(): string {
  const d = mkdtempSync(join(tmpdir(), 'asm-set-'));
  temp.push(d);
  return d;
}

describe('monitor status (V1.0)', () => {
  it('reads only the plugin switch from settings.json and finds the installer', () => {
    const claudeDir = dir();
    const root = dir();
    expect(monitorStatus({ claudeDir, dataDir: dir(), monitorRoot: root })).toMatchObject({ installed: false, canManage: false });
    writeFileSync(join(claudeDir, 'settings.json'), JSON.stringify({ enabledPlugins: { [MONITOR_PLUGIN_ID]: true }, permissions: { allow: ['x'] } }));
    mkdirSync(join(root, 'tools'));
    writeFileSync(join(root, 'tools', 'install-monitor.mjs'), '');
    expect(monitorStatus({ claudeDir, dataDir: dir(), monitorRoot: root })).toMatchObject({ installed: true, enabled: true, canManage: true });
  });
});

async function makeApp() {
  const base = setup();
  const app = Fastify();
  const calls: string[][] = [];
  const root = dir();
  mkdirSync(join(root, 'tools'));
  writeFileSync(join(root, 'tools', 'install-monitor.mjs'), '');
  let purged = 0;
  registerSettingsRoutes(app, {
    repo: base.repo,
    dataDir: dir(),
    claudeDir: dir(),
    monitorRoot: root,
    version: 'test',
    beforePurge: () => undefined,
    afterPurge: () => void (purged += 1),
    snapshot: () => {
      throw new Error('unused');
    },
    runInstaller: async (args) => {
      calls.push(args);
      return { code: 0, output: 'Done.' };
    },
  });
  return { app, calls, purgedCount: () => purged, ...base };
}

describe('settings API (V1.0)', () => {
  it('installs or uninstalls the monitor only with confirmation, and audits it', async () => {
    const { app, calls, repo } = await makeApp();
    expect((await app.inject({ method: 'POST', url: '/api/monitor/install', payload: {} })).statusCode).toBe(400);
    const res = await app.inject({ method: 'POST', url: '/api/monitor/install', payload: { confirm: true } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, output: 'Done.' });
    expect(calls).toEqual([['install', '--yes']]);
    await app.inject({ method: 'POST', url: '/api/monitor/uninstall', payload: { confirm: true } });
    expect(calls.at(-1)).toEqual(['uninstall', '--yes']);
    expect(repo.listAudit(10).map((a) => a.action)).toEqual(['monitor.uninstall', 'monitor.install']);
  });

  it('exports every table as one JSON file and audits the export', async () => {
    const { app, repo } = await makeApp();
    repo.insertProject({ id: 'p1', name: 'Game', rootPath: 'C:/g', citySeed: 1, createdAt: 1, isDemo: false });
    const res = await app.inject({ method: 'GET', url: '/api/export' });
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="ai-studio-manager-export-/);
    const body = res.json() as { tables: Record<string, unknown[]> };
    expect(body.tables.projects).toHaveLength(1);
    expect(Object.keys(body.tables)).toEqual(expect.arrayContaining(['events', 'sessions', 'notes', 'delegations', 'audit_log']));
    expect(repo.listAudit(5)[0]!.action).toBe('data.export');
  });

  it('purges everything only with the typed phrase, then keeps just the purge record', async () => {
    const { app, repo, purgedCount } = await makeApp();
    repo.insertProject({ id: 'p1', name: 'Game', rootPath: 'C:/g', citySeed: 1, createdAt: 1, isDemo: false });
    repo.upsertNote({ id: 'n', projectId: null, departmentId: null, text: 't', status: 'open', createdAt: 1, updatedAt: 1 });
    expect((await app.inject({ method: 'POST', url: '/api/purge', payload: { confirm: true } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/purge', payload: { confirm: 'delete all' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/purge', payload: { confirm: 'DELETE ALL' } })).statusCode).toBe(204);
    expect(repo.listProjects()).toEqual([]);
    expect(repo.listNotes()).toEqual([]);
    expect(repo.listAudit(5).map((a) => a.action)).toEqual(['data.purge']);
    expect(purgedCount()).toBe(1);
  });

  it('is part of the full app', async () => {
    const base = setup();
    const app = await buildApp({ config: { port: 47821, devOrigins: [], webDistDir: join(tmpdir(), 'none') }, token: 'a'.repeat(64), ...base });
    const res = await app.inject({ method: 'GET', url: '/api/settings', headers: { host: HOST } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ monitor: { canManage: false } });
  });
});
