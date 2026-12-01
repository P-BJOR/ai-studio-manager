import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import {
  departmentById,
  isDelegationActive,
  type Delegation,
  type DelegationEvent,
  type DelegationEventKind,
  type Delta,
  type Project,
} from '@asm/shared';
import type { DelegationCreate } from '@asm/shared/schema';
import type { Repo } from '../store/repo.ts';

/**
 * Command center runner (V0.5, ADR-033). Starts `claude -p` in a project folder with the
 * Director's order on stdin, parses the `stream-json` output into progress events, and stops the
 * process tree on request. Shell tools are always disallowed; `bypassPermissions` is never used.
 */

/** Same secret patterns as the monitor plugin's emitter (which must stay dependency-free). */
const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[abpr]-[A-Za-z0-9-]{10,}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\b(password|passwd|pwd|secret|token|api[_-]?key|auth)\s*[=:]\s*\S+/gi,
];

export function scrubText(text: string, max: number): string {
  let out = text.length > max ? `${text.slice(0, max)}…` : text;
  for (const re of SECRET_PATTERNS) out = out.replace(re, '[redacted]');
  return out;
}

export const EVENT_TEXT_MAX = 4000;
export const RESULT_TEXT_MAX = 8000;
const MAX_STDERR_EVENTS = 40;

export interface RunnerOptions {
  /** Executable to run (default `claude`; tests pass `node`). */
  command: string;
  /** Arguments placed before the Claude arguments (tests pass a fake script). */
  prefixArgs?: string[];
  maxConcurrent?: number;
}

/** The Claude Code arguments for one delegation. */
export function claudeArgs(d: Pick<Delegation, 'mode' | 'departmentId'>, project: Pick<Project, 'name'>): string[] {
  const dept = d.departmentId ? departmentById(d.departmentId)?.name : null;
  const note = [
    `You were started from AI Studio Manager by the Director for the game project "${project.name}"${dept ? ` (department: ${dept})` : ''}.`,
    'You run without a terminal: you cannot ask questions, so make reasonable assumptions and say which.',
    d.mode === 'plan' ? 'Plan only: read and analyse, do not change any files.' : 'You may edit files in this project when the order needs it.',
    'Shell commands are not available. End with a short summary of what you did and what is left.',
  ].join(' ');
  return [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--permission-mode', d.mode === 'edit' ? 'acceptEdits' : 'plan',
    '--disallowedTools', 'Bash', 'PowerShell',
    '--append-system-prompt', note,
  ];
}

interface Running {
  child: ChildProcess;
  delegation: Delegation;
  seq: number;
  stderrEvents: number;
  stopping: boolean;
}

export class DelegationService {
  private readonly repo: Repo;
  private readonly push: (deltas: Delta[]) => void;
  private readonly opts: Required<RunnerOptions>;
  private readonly running = new Map<string, Running>();

  constructor(repo: Repo, push: (deltas: Delta[]) => void, opts: RunnerOptions) {
    this.repo = repo;
    this.push = push;
    this.opts = { prefixArgs: [], maxConcurrent: 2, ...opts };
  }

  get activeCount(): number {
    return this.running.size;
  }

  canStart(): boolean {
    return this.running.size < this.opts.maxConcurrent;
  }

  /** Starts a confirmed order in the project folder. The caller has validated project and input. */
  start(project: Project, input: DelegationCreate, now = Date.now()): Delegation {
    const d: Delegation = {
      id: randomUUID(),
      projectId: project.id,
      departmentId: input.departmentId,
      order: input.order,
      mode: input.mode,
      status: 'starting',
      sessionId: null,
      createdAt: now,
      startedAt: now,
      endedAt: null,
      exitCode: null,
      resultText: null,
      turns: null,
      error: null,
    };
    this.repo.saveDelegation(d);
    let child: ChildProcess;
    try {
      child = spawn(this.opts.command, [...this.opts.prefixArgs, ...claudeArgs(d, project)], {
        cwd: project.rootPath,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: process.env,
      });
    } catch (err) {
      return this.finish({ ...d, status: 'failed', endedAt: Date.now(), error: (err as Error).message.slice(0, 300) });
    }
    const run: Running = { child, delegation: d, seq: 0, stderrEvents: 0, stopping: false };
    this.running.set(d.id, run);
    this.push([{ entity: 'delegation', op: 'upsert', data: d }]);

    child.on('error', (err) => {
      const msg = (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'Claude Code CLI not found (is `claude` on PATH?)' : err.message;
      this.event(run, 'error', msg.slice(0, 300));
      run.delegation = { ...run.delegation, status: 'failed', error: msg.slice(0, 300) };
    });
    createInterface({ input: child.stdout! }).on('line', (line) => this.onLine(run, line));
    createInterface({ input: child.stderr! }).on('line', (line) => {
      if (!line.trim() || run.stderrEvents >= MAX_STDERR_EVENTS) return;
      run.stderrEvents += 1;
      this.event(run, 'stderr', scrubText(line, 500));
    });
    child.on('close', (code) => {
      this.running.delete(d.id);
      const cur = run.delegation;
      const status = run.stopping ? 'stopped' : isDelegationActive(cur.status) ? (code === 0 ? 'completed' : 'failed') : cur.status;
      const error = status === 'failed' && !cur.error ? `exit code ${code ?? 'unknown'}` : cur.error;
      this.finish({ ...cur, status, exitCode: code, endedAt: Date.now(), error });
    });
    child.stdin!.on('error', () => undefined); // the process may exit before reading the order
    child.stdin!.end(input.order);
    return d;
  }

  /** Stops a running delegation (its whole process tree). Returns false when it is not running. */
  stop(id: string): boolean {
    const run = this.running.get(id);
    if (!run) return false;
    run.stopping = true;
    const pid = run.child.pid;
    if (process.platform === 'win32' && pid) {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => run.child.kill());
    } else {
      run.child.kill('SIGTERM');
    }
    return true;
  }

  stopAll(): void {
    for (const id of [...this.running.keys()]) this.stop(id);
  }

  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  private finish(d: Delegation): Delegation {
    this.repo.saveDelegation(d);
    this.push([{ entity: 'delegation', op: 'upsert', data: d }]);
    return d;
  }

  private update(run: Running, patch: Partial<Delegation>): void {
    run.delegation = { ...run.delegation, ...patch };
    this.repo.saveDelegation(run.delegation);
    this.push([{ entity: 'delegation', op: 'upsert', data: run.delegation }]);
  }

  private event(run: Running, kind: DelegationEventKind, text: string, tool: string | null = null): void {
    run.seq += 1;
    const e: DelegationEvent = this.repo.appendDelegationEvent({ delegationId: run.delegation.id, seq: run.seq, at: Date.now(), kind, text, tool });
    this.push([{ entity: 'delegationEvent', op: 'append', data: e }]);
  }

  /** One line of Claude Code `stream-json` output. Unknown shapes are ignored. */
  private onLine(run: Running, line: string): void {
    let j: StreamLine;
    try {
      j = JSON.parse(line) as StreamLine;
    } catch {
      return;
    }
    if (j.type === 'system' && j.subtype === 'init') {
      this.update(run, { status: 'running', sessionId: typeof j.session_id === 'string' ? j.session_id : run.delegation.sessionId });
      this.event(run, 'system', `Session started${j.model ? ` (${j.model})` : ''}`);
      return;
    }
    if (j.type === 'assistant' && Array.isArray(j.message?.content)) {
      for (const c of j.message.content) {
        if (c.type === 'text' && typeof c.text === 'string' && c.text.trim()) this.event(run, 'text', scrubText(c.text, EVENT_TEXT_MAX));
        if (c.type === 'tool_use') this.event(run, 'tool', scrubText(describeToolInput(c.input), 300), typeof c.name === 'string' ? c.name.slice(0, 128) : 'tool');
      }
      return;
    }
    if (j.type === 'user' && Array.isArray(j.message?.content)) {
      for (const c of j.message.content) {
        if (c.type !== 'tool_result') continue;
        const text = typeof c.content === 'string' ? c.content : Array.isArray(c.content) ? (c.content as { text?: unknown }[]).map((x) => (typeof x?.text === 'string' ? x.text : '')).join(' ') : '';
        this.event(run, c.is_error ? 'error' : 'tool_result', scrubText(text.replace(/\s+/g, ' ').trim(), 300));
      }
      return;
    }
    if (j.type === 'result') {
      const failed = j.is_error === true || (typeof j.subtype === 'string' && j.subtype !== 'success');
      const resultText = typeof j.result === 'string' ? scrubText(j.result, RESULT_TEXT_MAX) : null;
      this.update(run, {
        status: failed ? 'failed' : 'completed',
        resultText,
        turns: typeof j.num_turns === 'number' ? j.num_turns : null,
        error: failed ? `Claude Code ended with "${String(j.subtype ?? 'error')}"` : null,
        sessionId: typeof j.session_id === 'string' ? j.session_id : run.delegation.sessionId,
      });
      this.event(run, 'result', resultText ? scrubText(resultText, EVENT_TEXT_MAX) : failed ? 'Failed' : 'Done');
    }
  }
}

interface StreamContent {
  type?: string;
  text?: unknown;
  name?: unknown;
  input?: unknown;
  content?: unknown;
  is_error?: unknown;
}
interface StreamLine {
  type?: string;
  subtype?: string;
  session_id?: unknown;
  model?: string;
  message?: { content?: StreamContent[] };
  result?: unknown;
  is_error?: unknown;
  num_turns?: unknown;
}

/** Short, content-light description of a tool call: the file, pattern or URL it targets. */
export function describeToolInput(input: unknown): string {
  if (!input || typeof input !== 'object') return '';
  const o = input as Record<string, unknown>;
  for (const key of ['file_path', 'notebook_path', 'path', 'pattern', 'url', 'query', 'description']) {
    if (typeof o[key] === 'string') return String(o[key]);
  }
  return '';
}
