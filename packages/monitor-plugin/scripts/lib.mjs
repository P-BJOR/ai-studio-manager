// AI Studio Manager monitor: sanitizing event emitter library.
// Zero dependencies. Must never throw to the caller, never write to stdout.
// Every field that leaves this module is listed explicitly in sanitize();
// anything not listed (prompts, responses, tool output, file contents) is dropped.

import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export const SCHEMA_VERSION = 1;
export const MAX_STDIN_BYTES = 1024 * 1024;
export const MAX_SPOOL_BYTES = 20 * 1024 * 1024;
export const POST_TIMEOUT_MS = 300;

const COMMAND_ALLOW_LIST = new Set([
  'git', 'npm', 'npx', 'node', 'pnpm', 'yarn', 'bun', 'tsc', 'vite', 'vitest', 'jest', 'eslint', 'prettier',
  'dotnet', 'msbuild', 'unity', 'blender', 'python', 'python3', 'py', 'pip', 'uv', 'cargo', 'rustc', 'make', 'cmake',
  'docker', 'claude', 'gh', 'ls', 'dir', 'cat', 'cd', 'pwd', 'mkdir', 'rm', 'cp', 'mv', 'echo', 'grep', 'rg', 'find',
  'head', 'tail', 'wc', 'sort', 'touch', 'powershell', 'pwsh', 'cmd', 'get-childitem', 'get-content', 'set-content',
  'test-path', 'select-string', 'new-item', 'remove-item', 'copy-item', 'move-item', 'get-command', 'start-process',
  'invoke-webrequest', 'curl', 'wget', 'tar', 'unzip', 'zip', '7z', 'ffmpeg', 'magick',
]);

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[abpr]-[A-Za-z0-9-]{10,}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\b(password|passwd|pwd|secret|token|api[_-]?key|auth)\s*[=:]\s*\S+/gi,
];
// Long opaque blobs (base64 keys etc.). Not applied to paths, where long names are legitimate.
const BLOB_PATTERN = /[A-Za-z0-9+_-]{40,}={0,2}/g;

export function scrub(value, { blobs = true } = {}) {
  let out = value;
  for (const re of SECRET_PATTERNS) out = out.replace(re, '[redacted]');
  if (blobs) out = out.replace(BLOB_PATTERN, '[redacted]');
  return out;
}

function str(value, max, { scrubSecrets = false, blobs = true } = {}) {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  let v = value.length > max ? value.slice(0, max) : value;
  if (scrubSecrets) v = scrub(v, { blobs });
  return v;
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** First word of a shell command, only if it is on the allow-list. Never the arguments. */
export function commandHead(command) {
  if (typeof command !== 'string') return undefined;
  const trimmed = command.trim().replace(/^&\s*/, '');
  const quoted = /^(["'])(.*?)\1/.exec(trimmed);
  const first = quoted ? (quoted[2] ?? '') : (trimmed.split(/[\s;&|()]+/)[0] ?? '');
  const name = basename(first.replace(/\\/g, '/'))
    .toLowerCase()
    .replace(/\.(exe|cmd|bat|ps1)$/, '');
  if (!name) return undefined;
  return COMMAND_ALLOW_LIST.has(name) ? name : 'other';
}

/** The file or directory a tool acts on. Paths only; never patterns, contents or URLs. */
export function toolTarget(toolInput) {
  if (!toolInput || typeof toolInput !== 'object') return undefined;
  const candidate = toolInput.file_path ?? toolInput.notebook_path ?? toolInput.path;
  if (typeof candidate !== 'string') return undefined;
  if (/^[a-z]+:\/\//i.test(candidate)) return undefined;
  return str(candidate, 1024, { scrubSecrets: true, blobs: false });
}

function modelName(model) {
  if (typeof model === 'string') return str(model, 128);
  if (model && typeof model === 'object') return str(model.id ?? model.display_name, 128);
  return undefined;
}

/**
 * Convert raw hook stdin JSON into the minimal IngestEvent.
 * Returns null when the input is not usable (missing session or event name).
 */
export function sanitize(input, now = Date.now()) {
  if (!input || typeof input !== 'object') return null;
  const hook = str(input.hook_event_name, 64);
  const sessionId = str(input.session_id, 128);
  if (!hook || !sessionId) return null;

  /** @type {Record<string, string | number | boolean | undefined>} */
  const ev = {
    v: SCHEMA_VERSION,
    eventId: randomUUID(),
    emittedAt: Math.floor(now),
    seq: Math.round((performance.timeOrigin + performance.now()) * 1000),
    pid: typeof process.ppid === 'number' ? process.ppid : undefined,
    hook,
    sessionId,
    agentId: str(input.agent_id, 128),
    agentType: str(input.agent_type, 128),
    cwd: str(input.cwd, 1024),
    permissionMode: str(input.permission_mode, 32),
  };

  switch (hook) {
    case 'SessionStart':
      ev.source = str(input.source, 32);
      ev.model = modelName(input.model);
      ev.sessionTitle = str(input.session_title, 160, { scrubSecrets: true });
      break;
    case 'SessionEnd':
      ev.reason = str(input.reason, 64);
      break;
    case 'UserPromptSubmit':
      ev.promptLength = typeof input.prompt === 'string' ? input.prompt.length : undefined;
      ev.sessionTitle = str(input.session_title, 160, { scrubSecrets: true });
      break;
    case 'PreToolUse':
    case 'PostToolUse':
    case 'PostToolUseFailure':
    case 'PermissionRequest':
    case 'PermissionDenied': {
      ev.toolName = str(input.tool_name, 128);
      ev.toolUseId = str(input.tool_use_id, 128);
      ev.mcpServer = str(input.mcp_server?.name, 128);
      ev.target = toolTarget(input.tool_input);
      if (ev.toolName === 'Bash' || ev.toolName === 'PowerShell') {
        ev.commandHead = commandHead(input.tool_input?.command);
      }
      if (hook === 'PostToolUse') {
        ev.ok = true;
        ev.durationMs = num(input.duration_ms);
      } else if (hook === 'PostToolUseFailure') {
        ev.ok = false;
        ev.durationMs = num(input.duration_ms);
      }
      break;
    }
    case 'Notification':
      ev.notificationType = str(input.notification_type, 64);
      break;
    case 'TaskCreated':
    case 'TaskCompleted':
      ev.taskId = str(input.task_id ?? input.task?.id, 128);
      ev.taskSubject = str(input.task_subject ?? input.subject ?? input.task?.subject, 160, { scrubSecrets: true });
      break;
    case 'StopFailure':
      ev.errorKind = str(input.error_type ?? input.error?.type ?? input.reason, 64) ?? 'unknown';
      break;
    case 'PreCompact':
    case 'PostCompact':
      ev.source = str(input.trigger, 32);
      break;
    default:
      break;
  }

  for (const key of Object.keys(ev)) if (ev[key] === undefined) delete ev[key];
  return ev;
}

export function dataDir(env = process.env) {
  if (env.ASM_DATA_DIR) return env.ASM_DATA_DIR;
  const base = env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
  return join(base, 'AIStudioManager');
}

export function readRuntime(dir) {
  try {
    const rt = JSON.parse(readFileSync(join(dir, 'runtime.json'), 'utf8'));
    if (typeof rt.port === 'number' && typeof rt.token === 'string') return rt;
  } catch {
    // app not running or never started
  }
  return null;
}

export function appendSpool(dir, ev) {
  try {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'spool.jsonl');
    try {
      if (statSync(file).size > MAX_SPOOL_BYTES) return false;
    } catch {
      // file does not exist yet
    }
    appendFileSync(file, JSON.stringify(ev) + '\n', 'utf8');
    return true;
  } catch {
    return false;
  }
}

// node:http instead of fetch: loading undici costs ~50 ms per hook process on Windows.
export function post(runtime, ev, timeoutMs = POST_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => {
      req.destroy();
      finish(false);
    }, timeoutMs);
    const body = JSON.stringify(ev);
    const req = request(
      {
        host: '127.0.0.1',
        port: runtime.port,
        path: '/ingest',
        method: 'POST',
        headers: {
          host: `127.0.0.1:${runtime.port}`,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          'x-asm-token': runtime.token,
        },
      },
      (res) => {
        res.resume();
        finish(res.statusCode >= 200 && res.statusCode < 300);
      },
    );
    req.on('error', () => finish(false));
    req.end(body);
  });
}

export async function readStdin(stream = process.stdin, maxBytes = MAX_STDIN_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    if (size + buf.length > maxBytes) {
      chunks.push(buf.subarray(0, maxBytes - size));
      break;
    }
    chunks.push(buf);
    size += buf.length;
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Full pipeline. Resolves to a status string for tests; never rejects. */
export async function run({ stdin = process.stdin, env = process.env } = {}) {
  try {
    if (env.ASM_DISABLE === '1') return 'disabled';
    const raw = await readStdin(stdin);
    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      return 'invalid-json';
    }
    const ev = sanitize(input);
    if (!ev) return 'ignored';
    const dir = dataDir(env);
    const runtime = readRuntime(dir);
    if (runtime && (await post(runtime, ev))) return 'posted';
    return appendSpool(dir, ev) ? 'spooled' : 'dropped';
  } catch {
    return 'error';
  }
}
