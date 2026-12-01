import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import {
  ASSET_KINDS,
  type AuditEntry,
  type Delegation,
  type DelegationEvent,
  type DelegationEventKind,
  type DelegationMode,
  type DelegationStatus,
  type Asset,
  type AssetKind,
  type DepartmentRule,
  type RoomLayout,
  type InventorySummary,
  type Note,
} from '@asm/shared';
import type {
  Activity,
  Agent,
  AgentState,
  Blocker,
  BlockerKind,
  DepartmentId,
  EventSummary,
  IngestEvent,
  Project,
  Provenance,
  Session,
  Task,
} from '@asm/shared';

type Row = Record<string, SQLInputValue>;

/** All data tables (fixed list: never built from input). */
const DATA_TABLES = [
  'events', 'projects', 'sessions', 'agents', 'activities', 'blockers', 'tasks',
  'assets', 'scans', 'department_rules', 'notes', 'delegations', 'delegation_events', 'audit_log', 'showcase_prefs',
] as const;

const b = (v: unknown): boolean => v === 1 || v === 1n;
const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

function parseLayout(v: unknown): RoomLayout | null {
  if (typeof v !== 'string' || !v) return null;
  try {
    const parsed = JSON.parse(v) as RoomLayout;
    return Array.isArray(parsed.west) && Array.isArray(parsed.east) ? parsed : null;
  } catch {
    return null;
  }
}

function toProject(r: Row): Project {
  return {
    id: String(r.id),
    name: String(r.name),
    rootPath: String(r.root_path),
    citySeed: Number(r.city_seed),
    createdAt: Number(r.created_at),
    isDemo: b(r.is_demo),
    layout: parseLayout(r.layout_json),
  };
}

function toSession(r: Row): Session {
  return {
    sessionId: String(r.session_id),
    projectId: s(r.project_id),
    cwd: s(r.cwd),
    entrypoint: s(r.entrypoint),
    model: s(r.model),
    name: s(r.name),
    permissionMode: s(r.permission_mode),
    registryStatus: s(r.registry_status),
    startedAt: Number(r.started_at),
    lastEventAt: Number(r.last_event_at),
    endedAt: n(r.ended_at),
    provenance: String(r.provenance) as Provenance,
  };
}

export interface AgentRow extends Agent {
  stateAt: number;
  failureStreak: number;
}

function toAgent(r: Row): AgentRow {
  return {
    agentId: String(r.agent_id),
    sessionId: String(r.session_id),
    parentAgentId: s(r.parent_agent_id),
    agentType: s(r.agent_type),
    isMain: b(r.is_main),
    state: String(r.state) as AgentState,
    stateProvenance: String(r.state_provenance) as Provenance,
    stateAt: Number(r.state_at),
    departmentId: s(r.department_id) as DepartmentId | null,
    currentTool: s(r.current_tool),
    currentTarget: s(r.current_target),
    lastEventAt: Number(r.last_event_at),
    startedAt: Number(r.started_at),
    endedAt: n(r.ended_at),
    provenance: String(r.provenance) as Provenance,
    failureStreak: Number(r.failure_streak),
  };
}

export function publicAgent(a: AgentRow): Agent {
  const { stateAt: _stateAt, failureStreak: _failureStreak, ...rest } = a;
  return rest;
}

function toActivity(r: Row): Activity {
  return {
    id: Number(r.id),
    agentId: String(r.agent_id),
    sessionId: String(r.session_id),
    toolName: String(r.tool_name),
    toolUseId: s(r.tool_use_id),
    target: s(r.target),
    commandHead: s(r.command_head),
    departmentId: String(r.department_id) as DepartmentId,
    startedAt: Number(r.started_at),
    endedAt: n(r.ended_at),
    ok: r.ok === null || r.ok === undefined ? null : b(r.ok),
    provenance: String(r.provenance) as Provenance,
  };
}

function toBlocker(r: Row): Blocker {
  return {
    id: Number(r.id),
    agentId: String(r.agent_id),
    sessionId: String(r.session_id),
    kind: String(r.kind) as BlockerKind,
    detail: s(r.detail),
    openedAt: Number(r.opened_at),
    closedAt: n(r.closed_at),
    provenance: String(r.provenance) as Provenance,
  };
}

function toTask(r: Row): Task {
  return {
    id: String(r.id),
    sessionId: String(r.session_id),
    subject: s(r.subject),
    status: String(r.status) as Task['status'],
    createdAt: Number(r.created_at),
    completedAt: n(r.completed_at),
    provenance: String(r.provenance) as Provenance,
  };
}

function toAsset(r: Row): Asset {
  return {
    projectId: String(r.project_id),
    path: String(r.path),
    kind: String(r.kind) as AssetKind,
    ext: String(r.ext),
    size: Number(r.size),
    mtime: Number(r.mtime),
    departmentId: String(r.department_id) as DepartmentId,
    provenance: String(r.provenance) as Provenance,
  };
}

function toRule(r: Row): DepartmentRule {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    priority: Number(r.priority),
    pattern: String(r.pattern),
    departmentId: String(r.department_id) as DepartmentId,
    createdAt: Number(r.created_at),
  };
}

function toNote(r: Row): Note {
  return {
    id: String(r.id),
    projectId: s(r.project_id),
    departmentId: s(r.department_id) as DepartmentId | null,
    text: String(r.text),
    status: String(r.status) === 'done' ? 'done' : 'open',
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

export interface AssetQuery {
  departmentId?: DepartmentId | null;
  kind?: AssetKind | null;
  /** Case-insensitive substring of the path. */
  search?: string | null;
  limit: number;
  offset: number;
}

function toDelegation(r: Row): Delegation {
  return {
    id: String(r.id),
    projectId: String(r.project_id),
    departmentId: s(r.department_id) as DepartmentId | null,
    order: String(r.order_text),
    mode: String(r.mode) as DelegationMode,
    status: String(r.status) as DelegationStatus,
    sessionId: s(r.session_id),
    createdAt: Number(r.created_at),
    startedAt: n(r.started_at),
    endedAt: n(r.ended_at),
    exitCode: n(r.exit_code),
    resultText: s(r.result_text),
    turns: n(r.turns),
    error: s(r.error),
  };
}

function toDelegationEvent(r: Row): DelegationEvent {
  return {
    id: Number(r.id),
    delegationId: String(r.delegation_id),
    seq: Number(r.seq),
    at: Number(r.at),
    kind: String(r.kind) as DelegationEventKind,
    text: String(r.text),
    tool: s(r.tool),
  };
}

function toAudit(r: Row): AuditEntry {
  return {
    id: Number(r.id),
    at: Number(r.at),
    action: String(r.action) as AuditEntry['action'],
    projectId: s(r.project_id),
    delegationId: s(r.delegation_id),
    detail: String(r.detail),
  };
}

function toEventSummary(r: Row): EventSummary {
  return {
    eventId: String(r.event_id),
    receivedAt: Number(r.received_at),
    emittedAt: Number(r.emitted_at),
    hook: String(r.hook),
    sessionId: String(r.session_id),
    agentId: s(r.agent_id),
    toolName: s(r.tool_name),
    source: String(r.source),
  };
}

/** node:sqlite does not accept booleans or undefined. */
function bind(v: unknown): SQLInputValue {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v as SQLInputValue;
}

export class Repo {
  readonly db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private all(sql: string, ...params: unknown[]): Row[] {
    return this.db.prepare(sql).all(...params.map(bind)) as Row[];
  }
  private get(sql: string, ...params: unknown[]): Row | undefined {
    return this.db.prepare(sql).get(...params.map(bind)) as Row | undefined;
  }
  private run(sql: string, ...params: unknown[]) {
    return this.db.prepare(sql).run(...params.map(bind));
  }

  // ---- events ----
  insertEvent(ev: IngestEvent, source: string, receivedAt: number): boolean {
    const res = this.run(
      `INSERT OR IGNORE INTO events (event_id, received_at, emitted_at, seq, session_id, agent_id, hook, tool_name, source, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ev.eventId, receivedAt, ev.emittedAt, ev.seq, ev.sessionId, ev.agentId, ev.hook, ev.toolName, source, JSON.stringify(ev),
    );
    return Number(res.changes) > 0;
  }
  eventSummary(eventId: string): EventSummary | undefined {
    const r = this.get('SELECT * FROM events WHERE event_id = ?', eventId);
    return r ? toEventSummary(r) : undefined;
  }
  recentEvents(limit: number, before?: number): EventSummary[] {
    const rows = before
      ? this.all('SELECT * FROM events WHERE received_at < ? ORDER BY received_at DESC, seq DESC LIMIT ?', before, limit)
      : this.all('SELECT * FROM events ORDER BY received_at DESC, seq DESC LIMIT ?', limit);
    return rows.map(toEventSummary);
  }
  eventCount(): number {
    return Number(this.get('SELECT COUNT(*) AS c FROM events')?.c ?? 0);
  }
  lastHookEventAt(): number | null {
    return n(this.get("SELECT MAX(received_at) AS m FROM events WHERE source = 'hook'")?.m);
  }
  pruneEvents(olderThan: number): number {
    const a = this.run('DELETE FROM events WHERE received_at < ?', olderThan);
    this.run('DELETE FROM activities WHERE started_at < ?', olderThan);
    this.run('DELETE FROM blockers WHERE closed_at IS NOT NULL AND closed_at < ?', olderThan);
    return Number(a.changes);
  }

  // ---- projects ----
  listProjects(): Project[] {
    return this.all('SELECT * FROM projects ORDER BY is_demo, name').map(toProject);
  }
  getProject(id: string): Project | undefined {
    const r = this.get('SELECT * FROM projects WHERE id = ?', id);
    return r ? toProject(r) : undefined;
  }
  insertProject(p: Project): void {
    this.run(
      'INSERT INTO projects (id, name, root_path, city_seed, created_at, is_demo, layout_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
      p.id, p.name, p.rootPath, p.citySeed, p.createdAt, p.isDemo, p.layout ? JSON.stringify(p.layout) : null,
    );
  }
  setLayout(id: string, layout: RoomLayout | null): void {
    this.run('UPDATE projects SET layout_json = ? WHERE id = ?', layout ? JSON.stringify(layout) : null, id);
  }
  deleteProject(id: string): void {
    this.run('DELETE FROM projects WHERE id = ?', id);
    this.deleteProjectData(id);
  }
  /** Inventory, rules and notes of a project (app database only). */
  deleteProjectData(id: string): void {
    this.run('DELETE FROM assets WHERE project_id = ?', id);
    this.run('DELETE FROM scans WHERE project_id = ?', id);
    this.run('DELETE FROM department_rules WHERE project_id = ?', id);
    this.run('DELETE FROM notes WHERE project_id = ?', id);
    this.run('DELETE FROM showcase_prefs WHERE project_id = ?', id);
  }

  // ---- showcase (ADR-039) ----
  getShowcasePrefs(projectId: string): unknown {
    const r = this.get('SELECT json FROM showcase_prefs WHERE project_id = ?', projectId);
    try {
      return r ? JSON.parse(String(r.json)) : null;
    } catch {
      return null;
    }
  }
  setShowcasePrefs(projectId: string, prefs: unknown): void {
    this.run('INSERT OR REPLACE INTO showcase_prefs (project_id, json) VALUES (?, ?)', projectId, JSON.stringify(prefs));
  }
  /** Model files of a project's inventory (glb, fbx, obj), for the showcase. */
  modelAssets(projectId: string): Asset[] {
    return this.all("SELECT * FROM assets WHERE project_id = ? AND ext IN ('glb', 'fbx', 'obj')", projectId).map(toAsset);
  }

  // ---- inventory (V0.4) ----
  /** Replaces the whole inventory of a project in one transaction. */
  replaceAssets(projectId: string, assets: Asset[]): void {
    this.tx(() => {
      this.run('DELETE FROM assets WHERE project_id = ?', projectId);
      const ins = this.db.prepare(
        'INSERT OR REPLACE INTO assets (project_id, path, kind, ext, size, mtime, department_id, provenance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const a of assets) ins.run(projectId, a.path, a.kind, a.ext, a.size, a.mtime, a.departmentId, a.provenance);
    });
  }
  allAssets(projectId: string): Asset[] {
    return this.all('SELECT * FROM assets WHERE project_id = ?', projectId).map(toAsset);
  }
  getAsset(projectId: string, path: string): Asset | undefined {
    const r = this.get('SELECT * FROM assets WHERE project_id = ? AND path = ?', projectId, path);
    return r ? toAsset(r) : undefined;
  }
  /** Re-labels departments after a rule change, without touching the disk. */
  updateAssetDepartments(projectId: string, changes: { path: string; departmentId: DepartmentId }[]): void {
    if (changes.length === 0) return;
    this.tx(() => {
      const up = this.db.prepare('UPDATE assets SET department_id = ? WHERE project_id = ? AND path = ?');
      for (const c of changes) up.run(c.departmentId, projectId, c.path);
    });
  }
  queryAssets(projectId: string, q: AssetQuery): { total: number; assets: Asset[] } {
    const where = ['project_id = ?'];
    const params: unknown[] = [projectId];
    if (q.departmentId) {
      where.push('department_id = ?');
      params.push(q.departmentId);
    }
    if (q.kind) {
      where.push('kind = ?');
      params.push(q.kind);
    }
    if (q.search) {
      where.push("LOWER(path) LIKE ? ESCAPE '\\'");
      params.push('%' + q.search.toLowerCase().replace(/[\\%_]/g, (c) => '\\' + c) + '%');
    }
    const sql = where.join(' AND ');
    const total = Number(this.get(`SELECT COUNT(*) AS c FROM assets WHERE ${sql}`, ...params)?.c ?? 0);
    const assets = this.all(`SELECT * FROM assets WHERE ${sql} ORDER BY mtime DESC, path LIMIT ? OFFSET ?`, ...params, q.limit, q.offset).map(toAsset);
    return { total, assets };
  }
  startScan(projectId: string, at: number, provenance: Provenance): void {
    this.run(
      `INSERT INTO scans (project_id, started_at, finished_at, files, bytes, truncated, error, provenance) VALUES (?, ?, NULL, 0, 0, 0, NULL, ?)
       ON CONFLICT(project_id) DO UPDATE SET started_at = excluded.started_at, provenance = excluded.provenance`,
      projectId, at, provenance,
    );
  }
  finishScan(projectId: string, at: number, result: { files: number; bytes: number; truncated: boolean; error: string | null }): void {
    this.run(
      'UPDATE scans SET finished_at = ?, files = ?, bytes = ?, truncated = ?, error = ? WHERE project_id = ?',
      at, result.files, result.bytes, result.truncated, result.error, projectId,
    );
  }
  /** Inventory summary from the stored assets and the last scan record; null when never scanned. */
  inventorySummary(projectId: string, scanning = false, recentLimit = 20): InventorySummary | null {
    const scan = this.get('SELECT * FROM scans WHERE project_id = ?', projectId);
    if (!scan && !scanning) return null;
    const byDepartment: InventorySummary['byDepartment'] = {};
    for (const r of this.all('SELECT department_id AS d, COUNT(*) AS c, SUM(size) AS b FROM assets WHERE project_id = ? GROUP BY department_id', projectId)) {
      byDepartment[String(r.d) as DepartmentId] = { files: Number(r.c), bytes: Number(r.b ?? 0) };
    }
    const byKind: InventorySummary['byKind'] = {};
    for (const r of this.all('SELECT kind AS k, COUNT(*) AS c, SUM(size) AS b FROM assets WHERE project_id = ? GROUP BY kind', projectId)) {
      const k = String(r.k) as AssetKind;
      if ((ASSET_KINDS as readonly string[]).includes(k)) byKind[k] = { files: Number(r.c), bytes: Number(r.b ?? 0) };
    }
    const totals = this.get('SELECT COUNT(*) AS c, SUM(size) AS b FROM assets WHERE project_id = ?', projectId);
    const recent = this.all('SELECT * FROM assets WHERE project_id = ? ORDER BY mtime DESC, path LIMIT ?', projectId, recentLimit).map(toAsset);
    return {
      projectId,
      scannedAt: n(scan?.finished_at),
      scanning,
      files: Number(totals?.c ?? 0),
      bytes: Number(totals?.b ?? 0),
      truncated: b(scan?.truncated),
      error: s(scan?.error),
      byDepartment,
      byKind,
      recent,
      provenance: (s(scan?.provenance) ?? 'observed') as Provenance,
    };
  }
  scannedProjectIds(): string[] {
    return this.all('SELECT project_id FROM scans').map((r) => String(r.project_id));
  }

  // ---- department rules (V0.4) ----
  rulesForProject(projectId: string): DepartmentRule[] {
    return this.all('SELECT * FROM department_rules WHERE project_id = ? ORDER BY priority, created_at', projectId).map(toRule);
  }
  allRules(): DepartmentRule[] {
    return this.all('SELECT * FROM department_rules ORDER BY project_id, priority').map(toRule);
  }
  replaceRules(projectId: string, rules: DepartmentRule[]): void {
    this.tx(() => {
      this.run('DELETE FROM department_rules WHERE project_id = ?', projectId);
      for (const r of rules) {
        this.run(
          'INSERT INTO department_rules (id, project_id, priority, pattern, department_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          r.id, projectId, r.priority, r.pattern, r.departmentId, r.createdAt,
        );
      }
    });
  }

  // ---- Director notes (V0.4) ----
  listNotes(): Note[] {
    return this.all("SELECT * FROM notes ORDER BY status = 'done', updated_at DESC LIMIT 500").map(toNote);
  }
  getNote(id: string): Note | undefined {
    const r = this.get('SELECT * FROM notes WHERE id = ?', id);
    return r ? toNote(r) : undefined;
  }
  upsertNote(x: Note): void {
    this.run(
      `INSERT INTO notes (id, project_id, department_id, text, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, department_id = excluded.department_id, text = excluded.text,
         status = excluded.status, updated_at = excluded.updated_at`,
      x.id, x.projectId, x.departmentId, x.text, x.status, x.createdAt, x.updatedAt,
    );
  }
  deleteNote(id: string): void {
    this.run('DELETE FROM notes WHERE id = ?', id);
  }

  // ---- sessions ----
  getSession(id: string): Session | undefined {
    const r = this.get('SELECT * FROM sessions WHERE session_id = ?', id);
    return r ? toSession(r) : undefined;
  }
  sessionHasHooks(id: string): boolean {
    return b(this.get('SELECT has_hooks FROM sessions WHERE session_id = ?', id)?.has_hooks);
  }
  upsertSession(x: Session, hasHooks: boolean): void {
    this.run(
      `INSERT INTO sessions (session_id, project_id, cwd, entrypoint, model, name, permission_mode, registry_status,
         started_at, last_event_at, ended_at, provenance, has_hooks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(session_id) DO UPDATE SET project_id=excluded.project_id, cwd=excluded.cwd, entrypoint=excluded.entrypoint,
         model=excluded.model, name=excluded.name, permission_mode=excluded.permission_mode, registry_status=excluded.registry_status,
         started_at=excluded.started_at, last_event_at=excluded.last_event_at, ended_at=excluded.ended_at,
         provenance=excluded.provenance, has_hooks=MAX(has_hooks, excluded.has_hooks)`,
      x.sessionId, x.projectId, x.cwd, x.entrypoint, x.model, x.name, x.permissionMode, x.registryStatus,
      x.startedAt, x.lastEventAt, x.endedAt, x.provenance, hasHooks,
    );
  }
  listSessions(since: number): Session[] {
    return this.all(
      'SELECT * FROM sessions WHERE ended_at IS NULL OR last_event_at >= ? ORDER BY last_event_at DESC',
      since,
    ).map(toSession);
  }
  allOpenSessions(): Session[] {
    return this.all('SELECT * FROM sessions WHERE ended_at IS NULL').map(toSession);
  }
  allSessions(): Session[] {
    return this.all('SELECT * FROM sessions').map(toSession);
  }

  // ---- agents ----
  getAgent(id: string): AgentRow | undefined {
    const r = this.get('SELECT * FROM agents WHERE agent_id = ?', id);
    return r ? toAgent(r) : undefined;
  }
  agentsOfSession(sessionId: string): AgentRow[] {
    return this.all('SELECT * FROM agents WHERE session_id = ?', sessionId).map(toAgent);
  }
  listAgentsForSessions(sessionIds: string[]): AgentRow[] {
    if (sessionIds.length === 0) return [];
    const placeholders = sessionIds.map(() => '?').join(',');
    return this.all(`SELECT * FROM agents WHERE session_id IN (${placeholders})`, ...sessionIds).map(toAgent);
  }
  upsertAgent(a: AgentRow): void {
    this.run(
      `INSERT INTO agents (agent_id, session_id, parent_agent_id, agent_type, is_main, state, state_provenance, state_at,
         department_id, current_tool, current_target, last_event_at, started_at, ended_at, provenance, failure_streak)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(agent_id) DO UPDATE SET session_id=excluded.session_id, parent_agent_id=excluded.parent_agent_id,
         agent_type=excluded.agent_type, is_main=excluded.is_main, state=excluded.state, state_provenance=excluded.state_provenance,
         state_at=excluded.state_at, department_id=excluded.department_id, current_tool=excluded.current_tool,
         current_target=excluded.current_target, last_event_at=excluded.last_event_at, started_at=excluded.started_at,
         ended_at=excluded.ended_at, provenance=excluded.provenance, failure_streak=excluded.failure_streak`,
      a.agentId, a.sessionId, a.parentAgentId, a.agentType, a.isMain, a.state, a.stateProvenance, a.stateAt,
      a.departmentId, a.currentTool, a.currentTarget, a.lastEventAt, a.startedAt, a.endedAt, a.provenance, a.failureStreak,
    );
  }

  // ---- activities ----
  insertActivity(a: Omit<Activity, 'id'>): Activity {
    const res = this.run(
      `INSERT INTO activities (agent_id, session_id, tool_name, tool_use_id, target, command_head, department_id, started_at, ended_at, ok, provenance)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      a.agentId, a.sessionId, a.toolName, a.toolUseId, a.target, a.commandHead, a.departmentId, a.startedAt, a.endedAt, a.ok, a.provenance,
    );
    return { ...a, id: Number(res.lastInsertRowid) };
  }
  findActivityByToolUse(agentId: string, toolUseId: string): Activity | undefined {
    const r = this.get('SELECT * FROM activities WHERE agent_id = ? AND tool_use_id = ? ORDER BY id DESC LIMIT 1', agentId, toolUseId);
    return r ? toActivity(r) : undefined;
  }
  updateActivity(a: Activity): void {
    this.run(
      'UPDATE activities SET target=?, command_head=?, department_id=?, started_at=?, ended_at=?, ok=? WHERE id=?',
      a.target, a.commandHead, a.departmentId, a.startedAt, a.endedAt, a.ok, a.id,
    );
  }
  recentActivities(limit: number): Activity[] {
    return this.all('SELECT * FROM activities ORDER BY started_at DESC, id DESC LIMIT ?', limit).map(toActivity);
  }
  activitiesOfAgent(agentId: string, limit: number): Activity[] {
    return this.all('SELECT * FROM activities WHERE agent_id = ? ORDER BY started_at DESC, id DESC LIMIT ?', agentId, limit).map(toActivity);
  }

  // ---- blockers ----
  openBlocker(agentId: string, kind: BlockerKind): Blocker | undefined {
    const r = this.get('SELECT * FROM blockers WHERE agent_id = ? AND kind = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1', agentId, kind);
    return r ? toBlocker(r) : undefined;
  }
  openBlockersOfAgent(agentId: string): Blocker[] {
    return this.all('SELECT * FROM blockers WHERE agent_id = ? AND closed_at IS NULL', agentId).map(toBlocker);
  }
  openBlockersOfSession(sessionId: string): Blocker[] {
    return this.all('SELECT * FROM blockers WHERE session_id = ? AND closed_at IS NULL', sessionId).map(toBlocker);
  }
  insertBlocker(x: Omit<Blocker, 'id'>): Blocker {
    const res = this.run(
      'INSERT INTO blockers (agent_id, session_id, kind, detail, opened_at, closed_at, provenance) VALUES (?, ?, ?, ?, ?, ?, ?)',
      x.agentId, x.sessionId, x.kind, x.detail, x.openedAt, x.closedAt, x.provenance,
    );
    return { ...x, id: Number(res.lastInsertRowid) };
  }
  closeBlocker(x: Blocker, at: number): Blocker {
    this.run('UPDATE blockers SET closed_at = ? WHERE id = ?', at, x.id);
    return { ...x, closedAt: at };
  }
  listBlockers(closedSince: number): Blocker[] {
    return this.all(
      'SELECT * FROM blockers WHERE closed_at IS NULL OR closed_at >= ? ORDER BY opened_at DESC LIMIT 500',
      closedSince,
    ).map(toBlocker);
  }
  blockersOfAgent(agentId: string, limit: number): Blocker[] {
    return this.all('SELECT * FROM blockers WHERE agent_id = ? ORDER BY opened_at DESC LIMIT ?', agentId, limit).map(toBlocker);
  }

  // ---- tasks ----
  getTask(id: string): Task | undefined {
    const r = this.get('SELECT * FROM tasks WHERE id = ?', id);
    return r ? toTask(r) : undefined;
  }
  upsertTask(t: Task): void {
    this.run(
      `INSERT INTO tasks (id, session_id, subject, status, created_at, completed_at, provenance) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET subject=COALESCE(excluded.subject, subject), status=excluded.status,
         completed_at=excluded.completed_at`,
      t.id, t.sessionId, t.subject, t.status, t.createdAt, t.completedAt, t.provenance,
    );
  }
  listTasks(limit: number): Task[] {
    return this.all("SELECT * FROM tasks ORDER BY status = 'completed', created_at DESC LIMIT ?", limit).map(toTask);
  }

  // ---- command center (V0.5) ----
  saveDelegation(d: Delegation): void {
    this.run(
      `INSERT INTO delegations (id, project_id, department_id, order_text, mode, status, session_id, created_at, started_at, ended_at, exit_code, result_text, turns, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, session_id = excluded.session_id, started_at = excluded.started_at,
         ended_at = excluded.ended_at, exit_code = excluded.exit_code, result_text = excluded.result_text, turns = excluded.turns, error = excluded.error`,
      d.id, d.projectId, d.departmentId, d.order, d.mode, d.status, d.sessionId, d.createdAt, d.startedAt, d.endedAt, d.exitCode, d.resultText, d.turns, d.error,
    );
  }
  getDelegation(id: string): Delegation | undefined {
    const r = this.get('SELECT * FROM delegations WHERE id = ?', id);
    return r ? toDelegation(r) : undefined;
  }
  listDelegations(limit: number): Delegation[] {
    return this.all('SELECT * FROM delegations ORDER BY created_at DESC LIMIT ?', limit).map(toDelegation);
  }
  appendDelegationEvent(e: Omit<DelegationEvent, 'id'>): DelegationEvent {
    const res = this.run(
      'INSERT INTO delegation_events (delegation_id, seq, at, kind, text, tool) VALUES (?, ?, ?, ?, ?, ?)',
      e.delegationId, e.seq, e.at, e.kind, e.text, e.tool,
    );
    return { ...e, id: Number(res.lastInsertRowid) };
  }
  delegationEvents(delegationId: string, limit = 2000): DelegationEvent[] {
    return this.all('SELECT * FROM delegation_events WHERE delegation_id = ? ORDER BY seq LIMIT ?', delegationId, limit).map(toDelegationEvent);
  }
  /** Deletes a delegation and its stored progress (the audit log keeps its entries). */
  deleteDelegation(id: string): void {
    this.run('DELETE FROM delegation_events WHERE delegation_id = ?', id);
    this.run('DELETE FROM delegations WHERE id = ?', id);
  }
  /** Delegations still marked active from a previous server run (their process is gone). */
  markInterruptedDelegations(at: number): Delegation[] {
    const rows = this.all("SELECT * FROM delegations WHERE status IN ('starting', 'running')").map(toDelegation);
    for (const d of rows) this.saveDelegation({ ...d, status: 'interrupted', endedAt: at, error: 'the app was restarted while the session ran' });
    return rows;
  }
  insertAudit(e: Omit<AuditEntry, 'id'>): AuditEntry {
    const res = this.run('INSERT INTO audit_log (at, action, project_id, delegation_id, detail) VALUES (?, ?, ?, ?, ?)', e.at, e.action, e.projectId, e.delegationId, e.detail);
    return { ...e, id: Number(res.lastInsertRowid) };
  }
  listAudit(limit: number): AuditEntry[] {
    return this.all('SELECT * FROM audit_log ORDER BY at DESC, id DESC LIMIT ?', limit).map(toAudit);
  }

  // ---- export and purge (V1.0) ----
  /** Every table of the app database, row by row (for the Director's data export). */
  exportAll(): Record<string, Row[]> {
    const out: Record<string, Row[]> = {};
    for (const t of DATA_TABLES) out[t] = this.all(`SELECT * FROM ${t}`);
    return out;
  }
  /** Deletes all rows of every table (the schema stays). */
  purgeAll(): void {
    this.tx(() => {
      for (const t of DATA_TABLES) this.run(`DELETE FROM ${t}`);
    });
  }

  // ---- demo cleanup ----
  deleteDemoData(): void {
    const demoSessions = this.all("SELECT session_id FROM sessions WHERE provenance = 'demo'").map((r) => String(r.session_id));
    for (const id of demoSessions) {
      this.run('DELETE FROM agents WHERE session_id = ?', id);
      this.run('DELETE FROM activities WHERE session_id = ?', id);
      this.run('DELETE FROM blockers WHERE session_id = ?', id);
      this.run('DELETE FROM tasks WHERE session_id = ?', id);
      this.run('DELETE FROM sessions WHERE session_id = ?', id);
    }
    this.run("DELETE FROM events WHERE source = 'demo'");
    for (const r of this.all('SELECT id FROM projects WHERE is_demo = 1')) this.deleteProjectData(String(r.id));
    this.run('DELETE FROM projects WHERE is_demo = 1');
  }
}
