import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { removeAllCustom } from './showcase.ts';
import { z } from 'zod';
import type { Snapshot } from '@asm/shared';
import type { Repo } from './store/repo.ts';

/**
 * Settings, data export / purge and monitor plugin management (V1.0, ADR-034). Every action that
 * reaches outside the app database (monitor install/uninstall) needs `confirm: true`, sent only from
 * the app's confirmation dialog; the purge needs the typed phrase. All of them are audited.
 */
export const MONITOR_PLUGIN_ID = 'ai-studio-monitor@ai-studio-manager';
export const PURGE_PHRASE = 'DELETE ALL';

export interface SettingsDeps {
  repo: Repo;
  dataDir?: string;
  dbPath?: string;
  claudeDir?: string;
  /** Folder that contains `tools/install-monitor.mjs` and the plugin (the repository or the app resources). */
  monitorRoot?: string;
  version: string;
  /** Called before a purge: stop demo traffic, running sessions and scans. */
  beforePurge(): void;
  /** Called after a purge: reload caches and send every client a fresh snapshot. */
  afterPurge(): void;
  snapshot(): Snapshot;
  /** Runs the monitor installer; tests replace it. */
  runInstaller?(args: string[]): Promise<{ code: number; output: string }>;
}

export interface MonitorStatus {
  installed: boolean;
  enabled: boolean | null;
  settingsPath: string | null;
  lastBackup: string | null;
  canManage: boolean;
}

const ConfirmSchema = z.object({ confirm: z.literal(true) }).strict();
const PurgeSchema = z.object({ confirm: z.literal(PURGE_PHRASE) }).strict();

export function monitorStatus(deps: Pick<SettingsDeps, 'claudeDir' | 'dataDir' | 'monitorRoot'>): MonitorStatus {
  const settingsPath = deps.claudeDir ? join(deps.claudeDir, 'settings.json') : null;
  let installed = false;
  let enabled: boolean | null = null;
  if (settingsPath && existsSync(settingsPath)) {
    try {
      // Read-only check of the plugin switch; nothing else in the file is used or shown.
      const json = JSON.parse(readFileSync(settingsPath, 'utf8')) as { enabledPlugins?: Record<string, unknown> };
      if (json.enabledPlugins && MONITOR_PLUGIN_ID in json.enabledPlugins) {
        installed = true;
        enabled = json.enabledPlugins[MONITOR_PLUGIN_ID] === true;
      }
    } catch {
      // unreadable settings: report as not installed
    }
  }
  let lastBackup: string | null = null;
  const dir = deps.dataDir ? join(deps.dataDir, 'backups') : null;
  if (dir && existsSync(dir)) {
    const files = readdirSync(dir).filter((f) => f.startsWith('settings.')).sort();
    lastBackup = files.length > 0 ? join(dir, files.at(-1)!) : null;
  }
  const canManage = Boolean(deps.monitorRoot && existsSync(join(deps.monitorRoot, 'tools', 'install-monitor.mjs')));
  return { installed, enabled, settingsPath, lastBackup, canManage };
}

function defaultInstaller(deps: SettingsDeps) {
  return (args: string[]) =>
    new Promise<{ code: number; output: string }>((resolve) => {
      // process.execPath is Node (browser version) or Electron in Node mode (desktop sidecar).
      const child = spawn(process.execPath, [join(deps.monitorRoot!, 'tools', 'install-monitor.mjs'), ...args], {
        env: { ...process.env, ASM_DATA_DIR: deps.dataDir, ...(deps.claudeDir ? { CLAUDE_CONFIG_DIR: deps.claudeDir } : {}) },
        windowsHide: true,
      });
      let output = '';
      const add = (b: Buffer) => (output = (output + b.toString('utf8')).slice(-8000));
      child.stdout.on('data', add);
      child.stderr.on('data', add);
      child.on('error', (err) => resolve({ code: 1, output: err.message }));
      child.on('close', (code) => resolve({ code: code ?? 1, output }));
    });
}

export function registerSettingsRoutes(app: FastifyInstance, deps: SettingsDeps): void {
  const { repo } = deps;

  app.get('/api/settings', async () => {
    let dbBytes: number | null = null;
    try {
      if (deps.dbPath) dbBytes = statSync(deps.dbPath).size;
    } catch {
      dbBytes = null;
    }
    return { version: deps.version, dataDir: deps.dataDir ?? null, dbBytes, monitor: monitorStatus(deps) };
  });

  app.get('/api/monitor/status', async () => monitorStatus(deps));

  for (const action of ['install', 'uninstall'] as const) {
    app.post(`/api/monitor/${action}`, async (req, reply) => {
      if (!ConfirmSchema.safeParse(req.body).success) return reply.code(400).send({ error: 'the change must be confirmed by the Director' });
      if (!monitorStatus(deps).canManage || !deps.dataDir) return reply.code(501).send({ error: 'the monitor installer is not available in this build' });
      const run = deps.runInstaller ?? defaultInstaller(deps);
      const res = await run([action, '--yes']);
      repo.insertAudit({ at: Date.now(), action: action === 'install' ? 'monitor.install' : 'monitor.uninstall', projectId: null, delegationId: null, detail: JSON.stringify({ exitCode: res.code }) });
      return { ok: res.code === 0, output: res.output, status: monitorStatus(deps) };
    });
  }

  // Everything the app has stored, as one JSON file (read from the app database only).
  app.get('/api/export', async (_req, reply) => {
    const data = repo.exportAll();
    repo.insertAudit({ at: Date.now(), action: 'data.export', projectId: null, delegationId: null, detail: JSON.stringify({ tables: Object.keys(data) }) });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    reply.header('content-type', 'application/json; charset=utf-8').header('content-disposition', `attachment; filename="ai-studio-manager-export-${stamp}.json"`);
    return { app: 'AI Studio Manager', version: deps.version, exportedAt: Date.now(), tables: data };
  });

  // Deletes everything in the app database (projects, history, inventory, notes, rules, sessions started
  // from the app, the audit log). Project folders and Claude Code are never touched.
  app.post('/api/purge', async (req, reply) => {
    if (!PurgeSchema.safeParse(req.body).success) return reply.code(400).send({ error: `type "${PURGE_PHRASE}" to confirm` });
    deps.beforePurge();
    repo.purgeAll();
    if (deps.dataDir) await removeAllCustom(deps.dataDir);
    repo.insertAudit({ at: Date.now(), action: 'data.purge', projectId: null, delegationId: null, detail: '{}' });
    deps.afterPurge();
    return reply.code(204).send();
  });
}
