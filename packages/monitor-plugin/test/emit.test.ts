import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { MONITORED_HOOKS } from '@asm/shared';
import { IngestEventSchema } from '@asm/shared/schema';
import { appendSpool, commandHead, sanitize, scrub, toolTarget } from '../scripts/lib.mjs';

const EMIT = fileURLToPath(new URL('../scripts/emit.mjs', import.meta.url));
const CANARY = 'CANARY7f3a';

function rawEvent(hook: string, extra: Record<string, unknown> = {}) {
  return {
    session_id: 'sess-1',
    transcript_path: `C:/Users/x/.claude/projects/p/${CANARY}-transcript.jsonl`,
    cwd: 'C:/Games/MyGame',
    hook_event_name: hook,
    permission_mode: 'default',
    ...extra,
  };
}

const contentHeavyExtras: Record<string, unknown> = {
  prompt: `please build ${CANARY} prompt`,
  last_assistant_message: `${CANARY} answer`,
  tool_name: 'Edit',
  tool_use_id: 'tu-1',
  tool_input: {
    file_path: 'C:/Games/MyGame/Assets/Scripts/Player.cs',
    old_string: `${CANARY} old`,
    new_string: `${CANARY} new`,
    content: `${CANARY} content`,
    command: `curl https://example.com/?q=${CANARY}`,
  },
  tool_response: { output: `${CANARY} output` },
  model: { id: 'claude-opus-5-5', display_name: 'Opus' },
  message: `${CANARY} notification text`,
  title: `${CANARY} title`,
};

describe('sanitize', () => {
  it('never lets content fields through, for every monitored hook (A8)', () => {
    for (const hook of MONITORED_HOOKS) {
      const ev = sanitize(rawEvent(hook, contentHeavyExtras));
      expect(ev, hook).not.toBeNull();
      expect(JSON.stringify(ev), hook).not.toContain(CANARY);
    }
  });

  it('produces events that pass the strict server schema for every hook', () => {
    for (const hook of MONITORED_HOOKS) {
      const ev = sanitize(rawEvent(hook, { ...contentHeavyExtras, agent_id: 'a1', agent_type: 'Explore' }));
      const parsed = IngestEventSchema.safeParse(ev);
      expect(parsed.success, `${hook}: ${parsed.success ? '' : parsed.error.message}`).toBe(true);
    }
  });

  it('keeps tool name, target path and duration', () => {
    const ev = sanitize(
      rawEvent('PostToolUse', {
        tool_name: 'Write',
        tool_use_id: 'tu-9',
        tool_input: { file_path: 'C:/Games/MyGame/Assets/UI/Menu.uxml', content: 'x' },
        duration_ms: 42,
      }),
    );
    expect(ev).toMatchObject({ hook: 'PostToolUse', toolName: 'Write', target: 'C:/Games/MyGame/Assets/UI/Menu.uxml', durationMs: 42, ok: true });
  });

  it('records prompt length only', () => {
    const ev = sanitize(rawEvent('UserPromptSubmit', { prompt: 'hello world' }));
    expect(ev?.promptLength).toBe(11);
    expect(JSON.stringify(ev)).not.toContain('hello');
  });

  it('returns null for unusable input', () => {
    expect(sanitize(null)).toBeNull();
    expect(sanitize({ hook_event_name: 'Stop' })).toBeNull();
    expect(sanitize('text')).toBeNull();
  });
});

describe('commandHead', () => {
  it('keeps only allow-listed first words', () => {
    expect(commandHead('git status')).toBe('git');
    expect(commandHead('"C:/Program Files/nodejs/npm.cmd" install')).toBe('npm');
    expect(commandHead('Get-ChildItem -Recurse')).toBe('get-childitem');
    expect(commandHead(`mysecrettool --token ${CANARY}`)).toBe('other');
    expect(commandHead(undefined)).toBeUndefined();
  });
});

describe('toolTarget and scrub', () => {
  it('drops URLs and keeps paths', () => {
    expect(toolTarget({ url: 'https://example.com' })).toBeUndefined();
    expect(toolTarget({ path: 'https://example.com/x' })).toBeUndefined();
    expect(toolTarget({ path: 'C:/Games/MyGame/Assets' })).toBe('C:/Games/MyGame/Assets');
  });
  it('keeps long legitimate paths', () => {
    const p = 'C:/Games/MyGame/Assets/Characters/Hero/Animations/hero_locomotion_blend_tree_controller_v2.controller';
    expect(toolTarget({ file_path: p })).toBe(p);
  });
  it('redacts secrets', () => {
    expect(scrub('key sk-abcdefghijklmnopqrstuv end')).toBe('key [redacted] end');
    expect(scrub('password=hunter2')).toBe('[redacted]');
    expect(scrub('ghp_abcdefghijklmnopqrstuvwxyz0123')).toBe('[redacted]');
  });
});

describe('appendSpool', () => {
  it('returns false instead of throwing when the directory cannot be created', () => {
    const dir = mkdtempSync(join(tmpdir(), 'asm-spool-'));
    const blocker = join(dir, 'file');
    writeFileSync(blocker, 'x');
    expect(appendSpool(join(blocker, 'sub'), { a: 1 })).toBe(false);
  });
});

// ---- process-level contract tests (A2) ----

interface RunResult { code: number | null; stdout: string; stderr: string; ms: number }

function runEmit(stdin: string, dataDir: string): Promise<RunResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [EMIT], {
      env: { ...process.env, ASM_DATA_DIR: dataDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr, ms: Date.now() - started }));
    child.stdin.end(stdin);
  });
}

const tempDirs: string[] = [];
let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tempDir() {
  const d = mkdtempSync(join(tmpdir(), 'asm-emit-'));
  tempDirs.push(d);
  return d;
}
const valid = JSON.stringify(rawEvent('PreToolUse', { tool_name: 'Read', tool_input: { file_path: 'C:/a.txt' } }));

describe('emit.mjs process contract', () => {
  it('exits 0 silently on invalid stdin', async () => {
    const r = await runEmit('not json {{{', tempDir());
    expect(r).toMatchObject({ code: 0, stdout: '', stderr: '' });
  });

  it('exits 0 silently on empty stdin', async () => {
    const r = await runEmit('', tempDir());
    expect(r).toMatchObject({ code: 0, stdout: '', stderr: '' });
  });

  it('spools when the app is not running', async () => {
    const dir = tempDir();
    const r = await runEmit(valid, dir);
    expect(r).toMatchObject({ code: 0, stdout: '', stderr: '' });
    const lines = readFileSync(join(dir, 'spool.jsonl'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ hook: 'PreToolUse', toolName: 'Read' });
  });

  it('posts to the app with the token when it is running', async () => {
    const dir = tempDir();
    const received: { token: string | undefined; body: string }[] = [];
    server = createServer((req: IncomingMessage, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received.push({ token: req.headers['x-asm-token'] as string | undefined, body });
        res.statusCode = 204;
        res.end();
      });
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    writeFileSync(join(dir, 'runtime.json'), JSON.stringify({ port, token: 'tok-123' }));
    const r = await runEmit(valid, dir);
    expect(r).toMatchObject({ code: 0, stdout: '', stderr: '' });
    expect(received).toHaveLength(1);
    expect(received[0]!.token).toBe('tok-123');
    expect(existsSync(join(dir, 'spool.jsonl'))).toBe(false);
  });

  it('falls back to the spool quickly when the app hangs', async () => {
    const dir = tempDir();
    server = createServer(() => {
      /* never respond */
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    writeFileSync(join(dir, 'runtime.json'), JSON.stringify({ port, token: 't' }));
    const r = await runEmit(valid, dir);
    expect(r).toMatchObject({ code: 0, stdout: '', stderr: '' });
    expect(r.ms).toBeLessThan(2500);
    expect(existsSync(join(dir, 'spool.jsonl'))).toBe(true);
  });

  it('falls back to the spool when the token is rejected', async () => {
    const dir = tempDir();
    server = createServer((_req, res) => {
      res.statusCode = 401;
      res.end();
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    writeFileSync(join(dir, 'runtime.json'), JSON.stringify({ port, token: 'wrong' }));
    const r = await runEmit(valid, dir);
    expect(r.code).toBe(0);
    expect(existsSync(join(dir, 'spool.jsonl'))).toBe(true);
  });
});
