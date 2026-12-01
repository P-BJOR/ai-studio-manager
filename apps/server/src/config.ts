import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT } from '@asm/shared';

export interface ServerConfig {
  port: number;
  host: '127.0.0.1';
  dataDir: string;
  dbPath: string;
  spoolPath: string;
  runtimePath: string;
  tokenPath: string;
  claudeDir: string;
  registryDir: string;
  webDistDir: string;
  /** Folder with `tools/install-monitor.mjs` and the monitor plugin (repository or app resources). */
  monitorRoot: string;
  /** Extra origins allowed to call the API (Vite dev server). */
  devOrigins: string[];
  retentionDays: number;
  staleAfterMs: number;
}

export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.ASM_DATA_DIR) return env.ASM_DATA_DIR;
  const base = env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
  return join(base, 'AIStudioManager');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const dataDir = resolveDataDir(env);
  const claudeDir = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const port = env.ASM_PORT ? Number(env.ASM_PORT) : DEFAULT_PORT;
  return {
    port,
    host: '127.0.0.1',
    dataDir,
    dbPath: join(dataDir, 'asm.db'),
    spoolPath: join(dataDir, 'spool.jsonl'),
    runtimePath: join(dataDir, 'runtime.json'),
    tokenPath: join(dataDir, 'ingest.token'),
    claudeDir,
    registryDir: join(claudeDir, 'sessions'),
    // The desktop app passes these for the bundled server (ADR-034); the defaults are the repository layout.
    webDistDir: env.ASM_WEB_DIST || fileURLToPath(new URL('../../web/dist', import.meta.url)),
    monitorRoot: env.ASM_MONITOR_ROOT || fileURLToPath(new URL('../../..', import.meta.url)),
    devOrigins: ['http://127.0.0.1:5173', 'http://localhost:5173'],
    retentionDays: 30,
    staleAfterMs: 10 * 60 * 1000,
  };
}
