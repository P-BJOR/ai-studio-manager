import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// The smoke test runs an isolated server: its own port, data dir and an empty Claude config dir,
// so it never touches the real app database, runtime file or session registry.
const PORT = 47901;
const sandbox = mkdtempSync(join(tmpdir(), 'asm-e2e-'));

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Uses the installed Microsoft Edge: no Playwright browser download needed.
    channel: 'msedge',
    viewport: { width: 1600, height: 900 },
  },
  webServer: {
    command: 'node --disable-warning=ExperimentalWarning apps/server/src/main.ts',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      ASM_PORT: String(PORT),
      ASM_DATA_DIR: join(sandbox, 'data'),
      CLAUDE_CONFIG_DIR: join(sandbox, 'claude'),
      // The command center runs a fake Claude Code CLI: the smoke test never starts a real session.
      ASM_CLAUDE_BIN: process.execPath,
      ASM_CLAUDE_PREFIX: JSON.stringify([fileURLToPath(new URL('./apps/server/test/fixtures/fake-claude.mjs', import.meta.url)), 'ok']),
    },
  },
});
