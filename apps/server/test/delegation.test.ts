import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuditEntry, Delegation, DelegationEvent, Project } from '@asm/shared';
import { buildApp, type AppDeps } from '../src/app.ts';
import { claudeArgs, DelegationService, scrubText } from '../src/delegation/runner.ts';
import { setup } from './helpers.ts';

const PORT = 47821;
const HOST = `127.0.0.1:${PORT}`;
const FAKE = fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url));
const temp: string[] = [];
const services: DelegationService[] = [];
afterEach(() => {
  for (const s of services.splice(0)) s.stopAll();
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function makeApp(mode: 'ok' | 'slow' | 'fail' = 'ok', maxConcurrent = 2) {
  const base = setup();
  const delegations = new DelegationService(base.repo, (d) => base.hub.push(d), { command: process.execPath, prefixArgs: [FAKE, mode], maxConcurrent });
  services.push(delegations);
  const deps: AppDeps = { config: { port: PORT, devOrigins: [], webDistDir: join(tmpdir(), 'asm-no-dist') }, token: 'a'.repeat(64), ...base, delegations };
  const app = await buildApp(deps);
  const root = mkdtempSync(join(tmpdir(), 'asm-deleg-'));
  temp.push(root);
  const project: Project = { id: 'p1', name: 'Game', rootPath: root, citySeed: 1, createdAt: 1, isDemo: false };
  base.repo.insertProject(project);
  base.repo.insertProject({ id: 'demo-x', name: 'Demo', rootPath: 'demo://x', citySeed: 2, createdAt: 2, isDemo: true });
  return { app, delegations, project, ...base };
}

const start = (app: Awaited<ReturnType<typeof makeApp>>['app'], body: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/delegations', headers: { host: HOST }, payload: body });

async function waitFor<T>(fn: () => T | undefined | false, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('command center (V0.5)', () => {
  it('builds Claude Code arguments without shell tools and never bypasses permissions', () => {
    const plan = claudeArgs({ mode: 'plan', departmentId: 'ui' }, { name: 'Game' });
    expect(plan).toEqual(expect.arrayContaining(['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'plan', '--disallowedTools', 'Bash', 'PowerShell']));
    expect(plan.join(' ')).toContain('department: UI');
    expect(claudeArgs({ mode: 'edit', departmentId: null }, { name: 'Game' })).toContain('acceptEdits');
    for (const args of [plan, claudeArgs({ mode: 'edit', departmentId: null }, { name: 'G' })]) expect(args.join(' ')).not.toMatch(/bypass|dangerously/i);
  });

  it('refuses unconfirmed, empty, demo and unknown-project orders', async () => {
    const { app } = await makeApp();
    expect((await start(app, { projectId: 'p1', order: 'Plan the UI' })).statusCode).toBe(400);
    expect((await start(app, { projectId: 'p1', order: 'Plan the UI', confirm: false })).statusCode).toBe(400);
    expect((await start(app, { projectId: 'p1', order: '   ', confirm: true })).statusCode).toBe(400);
    expect((await start(app, { projectId: 'demo-x', order: 'x', confirm: true })).statusCode).toBe(400);
    expect((await start(app, { projectId: 'nope', order: 'x', confirm: true })).statusCode).toBe(404);
    expect((await start(app, { projectId: 'p1', order: 'x', mode: 'bypass', confirm: true })).statusCode).toBe(400);
  });

  it('runs a confirmed order, stores scrubbed progress and the result, and audits the start', async () => {
    const { app, repo } = await makeApp('ok');
    const res = await start(app, { projectId: 'p1', departmentId: 'gameplay', order: 'Plan the player refactor', confirm: true });
    expect(res.statusCode).toBe(201);
    const d = res.json() as Delegation;
    expect(d).toMatchObject({ status: 'starting', mode: 'plan', departmentId: 'gameplay' });
    const done = await waitFor(() => {
      const x = repo.getDelegation(d.id);
      return x && x.endedAt ? x : undefined;
    });
    expect(done).toMatchObject({ status: 'completed', sessionId: 'fake-session-1', resultText: 'Plan: refactor Player.', turns: 2, exitCode: 0 });
    const detail = (await app.inject({ method: 'GET', url: `/api/delegations/${d.id}`, headers: { host: HOST } })).json() as { events: DelegationEvent[] };
    const kinds = detail.events.map((e) => e.kind);
    expect(kinds).toEqual(['system', 'text', 'tool', 'tool_result', 'result']);
    const text = detail.events.find((e) => e.kind === 'text')!.text;
    expect(text).toContain('Order: Plan the player refactor');
    expect(text).toContain('--permission-mode plan');
    expect(text).not.toContain('sk-abcdefghijklmnop');
    expect(detail.events.find((e) => e.kind === 'tool')).toMatchObject({ tool: 'Read', text: 'Assets/Scripts/Player.cs' });
    const audit = (await app.inject({ method: 'GET', url: '/api/audit', headers: { host: HOST } })).json() as AuditEntry[];
    expect(audit[0]).toMatchObject({ action: 'delegation.start', projectId: 'p1', delegationId: d.id });
    expect(JSON.parse(audit[0]!.detail)).toMatchObject({ mode: 'plan', order: 'Plan the player refactor' });
  });

  it('marks a failing session as failed with its stderr', async () => {
    const { app, repo } = await makeApp('fail');
    const d = (await start(app, { projectId: 'p1', order: 'x', mode: 'edit', confirm: true })).json() as Delegation;
    const done = await waitFor(() => {
      const x = repo.getDelegation(d.id);
      return x && x.endedAt ? x : undefined;
    });
    expect(done).toMatchObject({ status: 'failed', exitCode: 3, error: 'exit code 3' });
    expect(repo.delegationEvents(d.id).some((e) => e.kind === 'stderr' && e.text.includes('something broke'))).toBe(true);
  });

  it('stops a running session, limits concurrency, and deletes a transcript but keeps the audit entry', async () => {
    const { app, repo } = await makeApp('slow', 1);
    const d = (await start(app, { projectId: 'p1', order: 'long job', confirm: true })).json() as Delegation;
    await waitFor(() => repo.getDelegation(d.id)?.status === 'running');
    expect((await start(app, { projectId: 'p1', order: 'second', confirm: true })).statusCode).toBe(409);
    expect((await app.inject({ method: 'DELETE', url: `/api/delegations/${d.id}`, headers: { host: HOST } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: `/api/delegations/${d.id}/stop`, headers: { host: HOST } })).statusCode).toBe(202);
    const stopped = await waitFor(() => {
      const x = repo.getDelegation(d.id);
      return x && x.endedAt ? x : undefined;
    });
    expect(stopped.status).toBe('stopped');
    expect((await app.inject({ method: 'DELETE', url: `/api/delegations/${d.id}`, headers: { host: HOST } })).statusCode).toBe(204);
    expect(repo.getDelegation(d.id)).toBeUndefined();
    expect(repo.delegationEvents(d.id)).toEqual([]);
    expect(repo.listAudit(10).map((a) => a.action)).toEqual(['delegation.delete', 'delegation.stop', 'delegation.start']);
  });

  it('marks sessions left running by a previous server run as interrupted', async () => {
    const { repo } = await makeApp();
    repo.saveDelegation({ id: 'old', projectId: 'p1', departmentId: null, order: 'x', mode: 'plan', status: 'running', sessionId: null, createdAt: 1, startedAt: 1, endedAt: null, exitCode: null, resultText: null, turns: null, error: null });
    expect(repo.markInterruptedDelegations(5).map((d) => d.id)).toEqual(['old']);
    expect(repo.getDelegation('old')).toMatchObject({ status: 'interrupted', endedAt: 5 });
  });

  it('scrubs secrets and caps text', () => {
    expect(scrubText('token=abc123 and ghp_abcdefghijklmnopqrstuvwx', 100)).toBe('[redacted] and [redacted]');
    expect(scrubText('x'.repeat(10), 4)).toBe('xxxx…');
  });
});
