import { randomUUID } from 'node:crypto';
import type { Delta, IngestEvent, Project } from '@asm/shared';
import type { Projector } from '../projector/projector.ts';
import type { Repo } from '../store/repo.ts';

export type DemoScale = 'small' | 'large';

export const DEMO_PROJECTS: readonly Project[] = [
  { id: 'demo-neon-harbor', name: 'Neon Harbor (Demo)', rootPath: 'demo://neon-harbor', citySeed: 2077, createdAt: 0, isDemo: true },
  { id: 'demo-rust-belt', name: 'Rust Belt (Demo)', rootPath: 'demo://rust-belt', citySeed: 1984, createdAt: 0, isDemo: true },
  { id: 'demo-sky-docks', name: 'Sky Docks (Demo)', rootPath: 'demo://sky-docks', citySeed: 3001, createdAt: 0, isDemo: true },
];
/** Kept for backwards compatibility with V0.1 tests. */
export const DEMO_PROJECT: Project = DEMO_PROJECTS[0]!;

const SCALES: Record<DemoScale, { projects: number; sessionsPerProject: number; stepsPerTick: number; subagentChance: number }> = {
  small: { projects: 1, sessionsPerProject: 3, stepsPerTick: 1, subagentChance: 0.08 },
  large: { projects: 3, sessionsPerProject: 5, stepsPerTick: 5, subagentChance: 0.2 },
};

const RELATIVE_TARGETS = [
  'Assets/Scripts/Core/GameLoop.cs',
  'Assets/Scripts/Player/PlayerController.cs',
  'Assets/Characters/Runner/Runner.prefab',
  'Assets/Enemies/Drone/DroneAI.cs',
  'Assets/Environment/Docks/Docks.unity',
  'Assets/Buildings/Tower/Tower_A.fbx',
  'Assets/Props/Crates/Crate_Neon.prefab',
  'Assets/Animations/Runner/Run.anim',
  'Assets/VFX/Rain/RainSplash.vfx',
  'Assets/UI/HUD/Hud.uxml',
  'Docs/Lore/Factions.md',
  'Assets/Tests/EditMode/MovementTests.cs',
  'Assets/Imports/Textures/neon_sign_01.png',
  'CLAUDE.md',
];
const TOOLS = ['Read', 'Edit', 'Write', 'Grep', 'Read', 'Edit'];
const NAMES = ['Director', 'Builder', 'Animator', 'Scripter', 'Artist'];

interface DemoSession {
  sessionId: string;
  root: string;
  step: number;
  waitingTicks: number;
  pendingToolUse: string | null;
  subagentId: string | null;
  lastBase: Partial<IngestEvent> | null;
}

function pick<T>(xs: readonly T[]): T {
  return xs[Math.floor(Math.random() * xs.length)]!;
}

/**
 * Generates clearly labelled demo traffic. Events are stored with source `demo`,
 * live only in demo projects (`demo://` roots) and can be wiped in one call.
 */
export class DemoSimulator {
  private readonly repo: Repo;
  private readonly projector: Projector;
  private readonly onDeltas: (d: Delta[]) => void;
  private timer: NodeJS.Timeout | null = null;
  private sessions: DemoSession[] = [];
  private seq = 0;
  private scale: DemoScale = 'small';

  constructor(repo: Repo, projector: Projector, onDeltas: (d: Delta[]) => void) {
    this.repo = repo;
    this.projector = projector;
    this.onDeltas = onDeltas;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  start(intervalMs = 1200, scale: DemoScale = 'small'): Delta[] {
    if (this.timer) return [];
    this.scale = scale;
    const cfg = SCALES[scale];
    const deltas: Delta[] = [];
    const projects = DEMO_PROJECTS.slice(0, cfg.projects);
    for (const p of projects) {
      if (!this.repo.getProject(p.id)) {
        const project = { ...p, createdAt: Date.now() };
        this.repo.insertProject(project);
        deltas.push({ entity: 'project', op: 'upsert', data: project });
      }
    }
    this.projector.reloadProjects();
    this.sessions = projects.flatMap((p) =>
      Array.from({ length: cfg.sessionsPerProject }, () => ({
        sessionId: `demo-${randomUUID()}`,
        root: p.rootPath,
        step: 0,
        waitingTicks: 0,
        pendingToolUse: null,
        subagentId: null,
        lastBase: null,
      })),
    );
    for (const [i, s] of this.sessions.entries()) {
      const title = `Demo ${NAMES[i % NAMES.length]} ${Math.floor(i / NAMES.length) + 1}`;
      deltas.push(...this.emit(s, { hook: 'SessionStart', source: 'startup', model: 'demo-model', sessionTitle: title }));
    }
    this.timer = setInterval(() => this.onDeltas(this.tick()), intervalMs);
    return deltas;
  }

  stop(): Delta[] {
    if (!this.timer) return [];
    clearInterval(this.timer);
    this.timer = null;
    const deltas: Delta[] = [];
    for (const s of this.sessions) deltas.push(...this.emit(s, { hook: 'SessionEnd', reason: 'other' }));
    this.sessions = [];
    return deltas;
  }

  clear(): void {
    this.stop();
    this.repo.tx(() => this.repo.deleteDemoData());
    this.projector.reloadProjects();
  }

  /** One simulation tick (several session steps at large scale). Exposed for tests. */
  tick(): Delta[] {
    const out: Delta[] = [];
    for (let i = 0; i < SCALES[this.scale].stepsPerTick; i++) out.push(...this.step());
    return out;
  }

  private step(): Delta[] {
    const s = pick(this.sessions);
    if (!s) return [];
    if (s.waitingTicks > 0) {
      s.waitingTicks -= 1;
      if (s.waitingTicks === 0 && s.pendingToolUse) return this.finishTool(s, true);
      return [];
    }
    if (s.pendingToolUse) return this.finishTool(s, Math.random() > 0.1);

    s.step += 1;
    const roll = Math.random();
    if (s.step % 9 === 1) return this.emit(s, { hook: 'UserPromptSubmit', promptLength: 40 + Math.floor(Math.random() * 400) });
    if (s.subagentId && roll < 0.25) {
      const id = s.subagentId;
      s.subagentId = null;
      return this.emit(s, { hook: 'SubagentStop', agentId: id, agentType: 'qa-tester' });
    }
    if (!s.subagentId && roll < SCALES[this.scale].subagentChance) {
      s.subagentId = `demo-agent-${randomUUID()}`;
      return this.emit(s, { hook: 'SubagentStart', agentId: s.subagentId, agentType: 'qa-tester' });
    }
    if (roll < SCALES[this.scale].subagentChance + 0.04) return this.emit(s, { hook: 'Stop' });
    return this.startTool(s, roll > 0.93);
  }

  private startTool(s: DemoSession, needsPermission: boolean): Delta[] {
    const toolUseId = `demo-tu-${randomUUID()}`;
    const useSub = s.subagentId !== null && Math.random() < 0.5;
    const target = `${s.root}/${useSub ? 'Assets/Tests/PlayMode/CombatTests.cs' : pick(RELATIVE_TARGETS)}`;
    const base: Partial<IngestEvent> = { toolName: pick(TOOLS), toolUseId, target, ...(useSub ? { agentId: s.subagentId!, agentType: 'qa-tester' } : {}) };
    s.pendingToolUse = toolUseId;
    const deltas = this.emit(s, { hook: 'PreToolUse', ...base });
    if (needsPermission) {
      s.waitingTicks = 4;
      deltas.push(...this.emit(s, { hook: 'PermissionRequest', ...base }));
    }
    s.lastBase = base;
    return deltas;
  }

  private finishTool(s: DemoSession, ok: boolean): Delta[] {
    const base = s.lastBase ?? {};
    s.pendingToolUse = null;
    return this.emit(s, { hook: ok ? 'PostToolUse' : 'PostToolUseFailure', ...base, ok, durationMs: 200 + Math.floor(Math.random() * 3000) });
  }

  private emit(s: DemoSession, fields: Partial<IngestEvent> & { hook: string }): Delta[] {
    const ev: IngestEvent = {
      v: 1,
      eventId: randomUUID(),
      emittedAt: Date.now(),
      seq: ++this.seq,
      sessionId: s.sessionId,
      cwd: s.root,
      permissionMode: 'default',
      ...fields,
    };
    return this.projector.apply(ev, 'demo');
  }
}
