import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Delta, Session } from '@asm/shared';
import type { Projector } from '../projector/projector.ts';
import { mapProject } from '../projector/paths.ts';
import { publicAgent, type AgentRow, type Repo } from '../store/repo.ts';

/**
 * Reads the undocumented Claude Code session registry (~/.claude/sessions/<pid>.json).
 * Read-only. Only whitelisted metadata fields are used; everything derived is `inferred`.
 * Any parse error or format change degrades to "registry unavailable".
 */
export interface RegistryEntry {
  pid: number;
  sessionId: string;
  cwd: string | null;
  entrypoint: string | null;
  name: string | null;
  status: string | null;
  alive: boolean;
}

export function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function readRegistry(dir: string, alive: (pid: number) => boolean = isPidAlive): RegistryEntry[] | null {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => /^\d+\.json$/.test(f));
  } catch {
    return null;
  }
  const out: RegistryEntry[] = [];
  for (const f of files) {
    try {
      const raw = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>;
      const pid = typeof raw.pid === 'number' ? raw.pid : Number(f.split('.')[0]);
      const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId : null;
      if (!sessionId) continue;
      const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null);
      out.push({
        pid,
        sessionId,
        cwd: str(raw.cwd, 1024),
        entrypoint: str(raw.entrypoint, 64),
        name: str(raw.name, 160),
        status: str(raw.status, 32),
        alive: alive(pid),
      });
    } catch {
      // file being rewritten; try again next poll
    }
  }
  return out;
}

export class RegistryWatcher {
  private readonly repo: Repo;
  private readonly projector: Projector;
  private readonly dir: string;
  private readonly staleAfterMs: number;
  private readonly alive: (pid: number) => boolean;
  available = false;
  liveSessions = 0;
  private known = new Set<string>();

  constructor(opts: { repo: Repo; projector: Projector; dir: string; staleAfterMs: number; alive?: (pid: number) => boolean }) {
    this.repo = opts.repo;
    this.projector = opts.projector;
    this.dir = opts.dir;
    this.staleAfterMs = opts.staleAfterMs;
    this.alive = opts.alive ?? isPidAlive;
  }

  poll(now = Date.now()): Delta[] {
    const entries = readRegistry(this.dir, this.alive);
    this.available = entries !== null;
    const live = (entries ?? []).filter((e) => e.alive);
    this.liveSessions = live.length;
    const liveIds = new Set(live.map((e) => e.sessionId));
    const deltas: Delta[] = [];
    const projects = this.projector.getProjects();

    this.repo.tx(() => {
      for (const e of live) {
        const prev = this.repo.getSession(e.sessionId);
        const hasHooks = this.repo.sessionHasHooks(e.sessionId);
        const next: Session = prev
          ? { ...prev }
          : {
              sessionId: e.sessionId,
              projectId: null,
              cwd: e.cwd,
              entrypoint: e.entrypoint,
              model: null,
              name: e.name,
              permissionMode: null,
              registryStatus: e.status,
              startedAt: now,
              lastEventAt: now,
              endedAt: null,
              provenance: 'inferred',
            };
        next.entrypoint = e.entrypoint ?? next.entrypoint;
        next.registryStatus = e.status;
        if (e.name) next.name = e.name;
        if (!next.cwd) next.cwd = e.cwd;
        if (!hasHooks && next.endedAt !== null) next.endedAt = null; // registry says it is alive
        next.projectId = mapProject(next.cwd, projects, false)?.id ?? null;
        if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) {
          this.repo.upsertSession(next, false);
          deltas.push({ entity: 'session', op: 'upsert', data: next });
        }
        // Without hook data the registry is the only source of state: busy → working, else idle.
        const existingMain = this.repo.getAgent(e.sessionId);
        const main = existingMain ?? newMain(e.sessionId, now);
        if (!hasHooks || main.stateProvenance === 'inferred') {
          const state = e.status === 'busy' ? 'working' : 'idle';
          if (!existingMain || main.state !== state) {
            main.state = state;
            main.stateProvenance = 'inferred';
            main.stateAt = Math.max(main.stateAt, 0);
            main.endedAt = null;
            this.repo.upsertAgent(main);
            deltas.push({ entity: 'agent', op: 'upsert', data: publicAgent(main) });
          }
        }
      }

      // Sessions that disappeared from the registry, or went quiet for too long, are offline (inferred).
      for (const sess of this.repo.allOpenSessions()) {
        if (sess.provenance === 'demo' || liveIds.has(sess.sessionId)) continue;
        const vanished = entries !== null && this.known.has(sess.sessionId);
        const stale = now - sess.lastEventAt > this.staleAfterMs;
        if (!vanished && !stale) continue;
        const ended = { ...sess, endedAt: now, registryStatus: null };
        this.repo.upsertSession(ended, false);
        deltas.push({ entity: 'session', op: 'upsert', data: ended });
        for (const a of this.repo.agentsOfSession(sess.sessionId)) {
          if (a.state === 'offline') continue;
          a.state = 'offline';
          a.stateProvenance = 'inferred';
          a.stateAt = now;
          a.endedAt = now;
          a.currentTool = null;
          this.repo.upsertAgent(a);
          deltas.push({ entity: 'agent', op: 'upsert', data: publicAgent(a) });
        }
        for (const x of this.repo.openBlockersOfSession(sess.sessionId)) {
          deltas.push({ entity: 'blocker', op: 'upsert', data: this.repo.closeBlocker(x, now) });
        }
      }
    });

    if (entries !== null) this.known = liveIds;
    return deltas;
  }
}

function newMain(sessionId: string, now: number): AgentRow {
  return {
    agentId: sessionId,
    sessionId,
    parentAgentId: null,
    agentType: null,
    isMain: true,
    state: 'idle',
    stateProvenance: 'inferred',
    stateAt: 0,
    departmentId: null,
    currentTool: null,
    currentTarget: null,
    lastEventAt: now,
    startedAt: now,
    endedAt: null,
    provenance: 'inferred',
    failureStreak: 0,
  };
}
