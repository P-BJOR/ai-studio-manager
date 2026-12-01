import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { buildApp, buildHealth } from './app.ts';
import { loadConfig } from './config.ts';
import { DemoSimulator } from './demo/simulator.ts';
import { Hub } from './hub.ts';
import { drainSpool } from './ingest/spool.ts';
import { Projector } from './projector/projector.ts';
import { ensureLayouts } from './layouts.ts';
import { RegistryWatcher, isPidAlive } from './registry/watcher.ts';
import { ScanService } from './scanner/service.ts';
import { DelegationService } from './delegation/runner.ts';
import { openDatabase } from './store/db.ts';
import { Repo } from './store/repo.ts';
import { APP_VERSION } from './version.ts';

const config = loadConfig();
mkdirSync(config.dataDir, { recursive: true });

// Refuse to start twice: a second instance would steal the port or the runtime file.
if (existsSync(config.runtimePath)) {
  try {
    const rt = JSON.parse(readFileSync(config.runtimePath, 'utf8')) as { pid?: number; port?: number };
    if (rt.pid && rt.pid !== process.pid && isPidAlive(rt.pid)) {
      console.error(`AI Studio Manager is already running (pid ${rt.pid}) on http://127.0.0.1:${rt.port}`);
      process.exit(1);
    }
  } catch {
    // stale or corrupt runtime file: overwrite below
  }
}

function loadToken(): string {
  try {
    const t = readFileSync(config.tokenPath, 'utf8').trim();
    if (t.length >= 32) return t;
  } catch {
    // create below
  }
  const t = randomBytes(32).toString('hex');
  writeFileSync(config.tokenPath, t, { encoding: 'utf8', mode: 0o600 });
  return t;
}

const startedAt = Date.now();
const token = loadToken();
const repo = new Repo(openDatabase(config.dbPath));
const projector = new Projector(repo);
await ensureLayouts(repo, projector);
const hub = new Hub();
const registry = new RegistryWatcher({ repo, projector, dir: config.registryDir, staleAfterMs: config.staleAfterMs });
const demo = new DemoSimulator(repo, projector, (d) => hub.push(d));
const scanner = new ScanService(repo, projector, (d) => hub.push(d));
// Sessions started from the command center (V0.5). ASM_CLAUDE_BIN can point at another Claude Code binary.
// ASM_CLAUDE_PREFIX (JSON array) is for tests only: arguments placed before the Claude arguments.
const claudePrefix = process.env.ASM_CLAUDE_PREFIX ? (JSON.parse(process.env.ASM_CLAUDE_PREFIX) as string[]) : [];
const delegations = new DelegationService(repo, (d) => hub.push(d), { command: process.env.ASM_CLAUDE_BIN || 'claude', prefixArgs: claudePrefix });
const interrupted = repo.markInterruptedDelegations(startedAt);

const pruned = repo.pruneEvents(startedAt - config.retentionDays * 24 * 60 * 60 * 1000);
const drained = drainSpool(config.spoolPath, (ev) => projector.apply(ev, 'hook'));
registry.poll();

const app = await buildApp({ config, repo, projector, hub, token, registry, demo, scanner, delegations, startedAt, logger: false });
scanner.start();

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  console.error(`Could not listen on ${config.host}:${config.port}: ${(err as Error).message}`);
  process.exit(1);
}

// Publish the runtime file only once we accept connections, so emitters never wait on a dead port.
writeFileSync(config.runtimePath, JSON.stringify({ port: config.port, token, pid: process.pid, startedAt }), {
  encoding: 'utf8',
  mode: 0o600,
});

const timers = [
  setInterval(() => hub.push(registry.poll()), 2000),
  setInterval(() => {
    const r = drainSpool(config.spoolPath, (ev) => hub.push(projector.apply(ev, 'hook')));
    if (r.ingested > 0) hub.push([{ entity: 'health', op: 'upsert', data: buildHealth({ config, repo, projector, hub, token, registry, demo, startedAt }) }]);
  }, 10_000),
  setInterval(() => hub.push([{ entity: 'health', op: 'upsert', data: buildHealth({ config, repo, projector, hub, token, registry, demo, startedAt }) }]), 15_000),
];

console.log(`AI Studio Manager server v${APP_VERSION} on http://${config.host}:${config.port}`);
console.log(`  data dir: ${config.dataDir}`);
console.log(`  spool drained: ${drained.ingested} events (${drained.rejected} rejected), pruned ${pruned} old events`);
console.log(`  registry: ${registry.available ? `${registry.liveSessions} live session(s)` : 'not available'}`);
if (interrupted.length > 0) console.log(`  command center: ${interrupted.length} session(s) marked interrupted after the restart`);

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const t of timers) clearInterval(t);
  demo.stop();
  scanner.stop();
  delegations.stopAll();
  try {
    unlinkSync(config.runtimePath);
  } catch {
    // already gone
  }
  hub.close();
  await app.close();
  repo.db.close();
  process.exit(0);
}
// The desktop app (ADR-034) asks its sidecar server to stop over the IPC channel.
process.on('message', (m: unknown) => {
  if (m && typeof m === 'object' && (m as { type?: string }).type === 'shutdown') void shutdown();
});
// If the desktop app dies without asking, the IPC channel closes: stop instead of lingering on the port.
if (process.send) process.on('disconnect', () => void shutdown());
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGBREAK', shutdown);
