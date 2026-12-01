import type {
  AgentState,
  Blocker,
  BlockerKind,
  Delta,
  IngestEvent,
  Project,
  Provenance,
  Session,
} from '@asm/shared';
import { publicAgent, type AgentRow, type Repo } from '../store/repo.ts';
import { classifyDepartment, DEFAULT_PATH_RULES, layoutRules, rulesWithProject, type PathRule } from './departments.ts';
import { mapProject } from './paths.ts';

export type EventOrigin = 'hook' | 'demo';

export const FAILURE_STREAK_THRESHOLD = 3;

/**
 * Applies sanitized events to the state tables and returns the resulting deltas.
 * Facts taken directly from an event are `observed`; heuristics are `inferred`;
 * everything from the simulator is `demo`.
 */
export class Projector {
  private readonly repo: Repo;
  private projects: Project[] = [];

  constructor(repo: Repo) {
    this.repo = repo;
    this.reloadProjects();
  }

  reloadProjects(): void {
    this.projects = this.repo.listProjects();
    this.ruleCache.clear();
  }

  private readonly ruleCache = new Map<string, PathRule[]>();

  /** Department rules for a project: its own rules (V0.4) first, then the built-in ones. */
  rulesFor(projectId: string | null): PathRule[] {
    if (!projectId) return DEFAULT_PATH_RULES;
    let rules = this.ruleCache.get(projectId);
    if (!rules) {
      const layout = this.projects.find((p) => p.id === projectId)?.layout;
      rules = layout ? layoutRules(layout) : rulesWithProject(this.repo.rulesForProject(projectId));
      this.ruleCache.set(projectId, rules);
    }
    return rules;
  }

  /** True for folder-room studios: their rooms follow the project's folders, not game heuristics. */
  isFolderProject(projectId: string | null): boolean {
    return projectId !== null && Boolean(this.projects.find((p) => p.id === projectId)?.layout);
  }

  /** Call after a project's rules change. */
  invalidateRules(projectId?: string): void {
    if (projectId) this.ruleCache.delete(projectId);
    else this.ruleCache.clear();
  }

  apply(ev: IngestEvent, origin: EventOrigin, receivedAt = Date.now()): Delta[] {
    return this.repo.tx(() => this.applyInTx(ev, origin, receivedAt));
  }

  private applyInTx(ev: IngestEvent, origin: EventOrigin, receivedAt: number): Delta[] {
    if (!this.repo.insertEvent(ev, origin, receivedAt)) return []; // duplicate (spool replay)
    const deltas: Delta[] = [];
    const prov: Provenance = origin === 'demo' ? 'demo' : 'observed';
    const ts = ev.emittedAt;
    const summary = this.repo.eventSummary(ev.eventId);
    if (summary) deltas.push({ entity: 'event', op: 'append', data: summary });

    // ---- session ----
    const prevSession = this.repo.getSession(ev.sessionId);
    const session: Session = prevSession ?? {
      sessionId: ev.sessionId,
      projectId: null,
      cwd: null,
      entrypoint: null,
      model: null,
      name: null,
      permissionMode: null,
      registryStatus: null,
      startedAt: ts,
      lastEventAt: ts,
      endedAt: null,
      provenance: prov,
    };
    if (session.provenance === 'inferred') session.provenance = prov; // registry-first session now confirmed by hooks
    session.lastEventAt = Math.max(session.lastEventAt, ts);
    session.startedAt = Math.min(session.startedAt, ts);
    if (ev.cwd && !ev.agentId) session.cwd = ev.cwd;
    else if (ev.cwd && !session.cwd) session.cwd = ev.cwd;
    if (ev.model) session.model = ev.model;
    if (ev.permissionMode && !ev.agentId) session.permissionMode = ev.permissionMode;
    if (ev.sessionTitle) session.name = ev.sessionTitle;
    const project = mapProject(session.cwd, this.projects, origin === 'demo');
    session.projectId = project?.id ?? null;
    if (ev.hook === 'SessionEnd') session.endedAt = ts;
    // Activity after an (inferred) end revives the session; a late, older event (async ordering) does not.
    else if (session.endedAt !== null && (ev.hook === 'SessionStart' || ts > session.endedAt)) session.endedAt = null;
    this.repo.upsertSession(session, true);
    deltas.push({ entity: 'session', op: 'upsert', data: session });

    // ---- agents ----
    const main = this.ensureAgent(session.sessionId, session.sessionId, null, null, true, ts, prov);
    // The Desktop app's internal background helpers emit a bare SubagentStop (no start, no type).
    // Keep the event, but do not invent an agent for it.
    if (ev.hook === 'SubagentStop' && ev.agentId && !ev.agentType && !this.repo.getAgent(ev.agentId)) {
      return deltas;
    }
    const agent = ev.agentId
      ? this.ensureAgent(ev.agentId, session.sessionId, session.sessionId, ev.agentType ?? null, false, ts, prov)
      : main;
    if (ev.agentType && !agent.agentType) agent.agentType = ev.agentType;
    agent.lastEventAt = Math.max(agent.lastEventAt, ts);
    if (agent !== main) main.lastEventAt = Math.max(main.lastEventAt, ts);
    const fresh = ts >= agent.stateAt; // ignore state changes from out-of-order (older) events
    if (ev.hook !== 'SessionEnd' && ev.hook !== 'SubagentStop') {
      if (main.endedAt !== null && ts > main.endedAt) main.endedAt = null;
      if (agent.endedAt !== null && ts > agent.endedAt) agent.endedAt = null;
    }
    const setState = (a: AgentRow, state: AgentState, p: Provenance = prov) => {
      if (ts < a.stateAt) return;
      a.state = state;
      a.stateProvenance = p;
      a.stateAt = ts;
    };
    const changedBlockers: Blocker[] = [];
    const open = (a: AgentRow, kind: BlockerKind, detail: string | null) => {
      if (this.repo.openBlocker(a.agentId, kind)) return;
      changedBlockers.push(
        this.repo.insertBlocker({ agentId: a.agentId, sessionId: a.sessionId, kind, detail, openedAt: ts, closedAt: null, provenance: prov }),
      );
    };
    const close = (a: AgentRow, kinds: BlockerKind[]) => {
      for (const kind of kinds) {
        const x = this.repo.openBlocker(a.agentId, kind);
        if (x && x.openedAt <= ts) changedBlockers.push(this.repo.closeBlocker(x, ts));
      }
    };

    switch (ev.hook) {
      case 'SessionStart':
        main.endedAt = null;
        setState(main, 'idle');
        break;

      case 'SessionEnd':
        for (const a of this.repo.agentsOfSession(session.sessionId)) {
          const row = a.agentId === main.agentId ? main : a.agentId === agent.agentId ? agent : a;
          setState(row, 'offline');
          row.endedAt = ts;
          row.currentTool = null;
          if (row !== main && row !== agent) this.saveAgent(row, deltas);
        }
        for (const x of this.repo.openBlockersOfSession(session.sessionId)) changedBlockers.push(this.repo.closeBlocker(x, ts));
        break;

      case 'UserPromptSubmit':
        setState(main, 'thinking');
        main.endedAt = null;
        close(main, ['idle_waiting', 'stop_failure', 'permission']);
        break;

      case 'PreToolUse': {
        const toolName = ev.toolName ?? 'unknown';
        const existing = ev.toolUseId ? this.repo.findActivityByToolUse(agent.agentId, ev.toolUseId) : undefined;
        const departmentId = classifyDepartment({
          toolName,
          target: ev.target ?? null,
          commandHead: ev.commandHead ?? null,
          agentType: agent.agentType,
          projectRoot: project?.rootPath ?? null,
          strict: this.isFolderProject(project?.id ?? null),
        }, this.rulesFor(project?.id ?? null));
        if (existing) {
          // PostToolUse arrived first: complete the record, do not mark the agent as working.
          const updated = { ...existing, startedAt: Math.min(existing.startedAt, ts), target: ev.target ?? existing.target, departmentId };
          this.repo.updateActivity(updated);
          deltas.push({ entity: 'activity', op: 'upsert', data: updated });
        } else {
          const act = this.repo.insertActivity({
            agentId: agent.agentId,
            sessionId: session.sessionId,
            toolName,
            toolUseId: ev.toolUseId ?? null,
            target: ev.target ?? null,
            commandHead: ev.commandHead ?? null,
            departmentId,
            startedAt: ts,
            endedAt: null,
            ok: null,
            provenance: prov,
          });
          deltas.push({ entity: 'activity', op: 'upsert', data: act });
          if (fresh) {
            setState(agent, 'working');
            agent.currentTool = toolName;
            agent.currentTarget = ev.target ?? null;
            agent.departmentId = departmentId;
          }
        }
        break;
      }

      case 'PostToolUse':
      case 'PostToolUseFailure': {
        const ok = ev.hook === 'PostToolUse';
        const toolName = ev.toolName ?? 'unknown';
        const existing = ev.toolUseId ? this.repo.findActivityByToolUse(agent.agentId, ev.toolUseId) : undefined;
        if (existing) {
          const updated = { ...existing, endedAt: ts, ok };
          this.repo.updateActivity(updated);
          deltas.push({ entity: 'activity', op: 'upsert', data: updated });
        } else {
          const departmentId = classifyDepartment({
            toolName,
            target: ev.target ?? null,
            commandHead: ev.commandHead ?? null,
            agentType: agent.agentType,
            projectRoot: project?.rootPath ?? null,
            strict: this.isFolderProject(project?.id ?? null),
          }, this.rulesFor(project?.id ?? null));
          const act = this.repo.insertActivity({
            agentId: agent.agentId,
            sessionId: session.sessionId,
            toolName,
            toolUseId: ev.toolUseId ?? null,
            target: ev.target ?? null,
            commandHead: ev.commandHead ?? null,
            departmentId,
            startedAt: ev.durationMs ? ts - Math.round(ev.durationMs) : ts,
            endedAt: ts,
            ok,
            provenance: prov,
          });
          deltas.push({ entity: 'activity', op: 'upsert', data: act });
        }
        if (fresh) {
          setState(agent, 'thinking');
          agent.currentTool = null;
        }
        close(agent, ['permission']);
        if (ok) {
          agent.failureStreak = 0;
          close(agent, ['tool_failure_streak']);
        } else {
          agent.failureStreak += 1;
          if (agent.failureStreak >= FAILURE_STREAK_THRESHOLD) open(agent, 'tool_failure_streak', `${agent.failureStreak} failed tool calls in a row`);
        }
        break;
      }

      case 'PermissionRequest':
        setState(agent, 'waiting_for_director');
        open(agent, 'permission', ev.toolName ?? null);
        break;

      case 'PermissionDenied':
        setState(agent, 'thinking');
        close(agent, ['permission']);
        break;

      case 'Notification':
        if (ev.notificationType === 'permission_prompt') {
          setState(agent, 'waiting_for_director');
          open(agent, 'permission', null);
        } else if (ev.notificationType === 'idle_prompt') {
          setState(main, 'idle');
          open(main, 'idle_waiting', 'Waiting for your input');
        }
        break;

      case 'SubagentStart':
        agent.endedAt = null;
        setState(agent, 'thinking');
        break;

      case 'SubagentStop':
        setState(agent, 'offline');
        agent.endedAt = ts;
        agent.currentTool = null;
        for (const x of this.repo.openBlockersOfAgent(agent.agentId)) changedBlockers.push(this.repo.closeBlocker(x, ts));
        break;

      case 'Stop':
        setState(agent, 'idle');
        agent.currentTool = null;
        close(agent, ['permission']);
        break;

      case 'StopFailure':
        setState(agent, 'error');
        agent.currentTool = null;
        open(agent, 'stop_failure', ev.errorKind ?? null);
        break;

      case 'TaskCreated':
      case 'TaskCompleted': {
        if (!ev.taskId) break;
        const prev = this.repo.getTask(ev.taskId);
        const task = {
          id: ev.taskId,
          sessionId: session.sessionId,
          subject: ev.taskSubject ?? prev?.subject ?? null,
          status: ev.hook === 'TaskCompleted' ? ('completed' as const) : (prev?.status ?? ('open' as const)),
          createdAt: prev?.createdAt ?? ts,
          completedAt: ev.hook === 'TaskCompleted' ? ts : (prev?.completedAt ?? null),
          provenance: prov,
        };
        this.repo.upsertTask(task);
        deltas.push({ entity: 'task', op: 'upsert', data: task });
        break;
      }

      default:
        break;
    }

    this.saveAgent(main, deltas);
    if (agent !== main) this.saveAgent(agent, deltas);
    for (const x of changedBlockers) deltas.push({ entity: 'blocker', op: 'upsert', data: x });
    return deltas;
  }

  private ensureAgent(
    agentId: string,
    sessionId: string,
    parentAgentId: string | null,
    agentType: string | null,
    isMain: boolean,
    ts: number,
    prov: Provenance,
  ): AgentRow {
    const existing = this.repo.getAgent(agentId);
    if (existing) {
      if (existing.provenance === 'inferred') existing.provenance = prov;
      return existing;
    }
    return {
      agentId,
      sessionId,
      parentAgentId,
      agentType,
      isMain,
      state: 'idle',
      stateProvenance: 'inferred',
      stateAt: 0,
      departmentId: null,
      currentTool: null,
      currentTarget: null,
      lastEventAt: ts,
      startedAt: ts,
      endedAt: null,
      provenance: prov,
      failureStreak: 0,
    };
  }

  private saveAgent(a: AgentRow, deltas: Delta[]): void {
    this.repo.upsertAgent(a);
    deltas.push({ entity: 'agent', op: 'upsert', data: publicAgent(a) });
  }

  /** Re-map every session after a project was registered or removed. */
  remapSessions(): Delta[] {
    this.reloadProjects();
    const deltas: Delta[] = [];
    this.repo.tx(() => {
      for (const sess of this.repo.allSessions()) {
        const p = mapProject(sess.cwd, this.projects, sess.provenance === 'demo');
        const projectId = p?.id ?? null;
        if (projectId !== sess.projectId) {
          const next = { ...sess, projectId };
          this.repo.upsertSession(next, false);
          deltas.push({ entity: 'session', op: 'upsert', data: next });
        }
      }
    });
    return deltas;
  }

  getProjects(): Project[] {
    return this.projects;
  }
}
