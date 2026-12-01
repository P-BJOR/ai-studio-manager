import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, resolve } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import {
  ASSET_KINDS,
  DEPARTMENT_IDS,
  PREVIEW_MAX_BYTES,
  previewType,
  type AssetKind,
  type Delta,
  type DepartmentId,
  type DepartmentRule,
  type Health,
  type Note,
  type Project,
  type Snapshot,
} from '@asm/shared';
import { DelegationCreateSchema, IngestEventSchema, NoteCreateSchema, NoteUpdateSchema, RoomLayoutSchema, RulesReplaceSchema, RuleTestSchema } from '@asm/shared/schema';
import { applyLayout, checkLayoutFolders } from './layouts.ts';
import { registerShowcaseRoutes, removeCustomOf } from './showcase.ts';
import { autoLayout, listFolders } from './scanner/layout.ts';
import type { DelegationService } from './delegation/runner.ts';
import { registerSettingsRoutes } from './settings.ts';
import { DEFAULT_PATH_RULES, explainPath } from './projector/departments.ts';
import { isSensitiveName } from './scanner/scanner.ts';
import type { ScanService } from './scanner/service.ts';
import type { ServerConfig } from './config.ts';
import type { DemoSimulator } from './demo/simulator.ts';
import type { Hub } from './hub.ts';
import type { Projector } from './projector/projector.ts';
import { isInside, normalizePath } from './projector/paths.ts';
import type { RegistryWatcher } from './registry/watcher.ts';
import { publicAgent, type Repo } from './store/repo.ts';
import { APP_VERSION } from './version.ts';

export interface AppDeps {
  config: Pick<ServerConfig, 'port' | 'devOrigins' | 'webDistDir'> & Partial<Pick<ServerConfig, 'dataDir' | 'dbPath' | 'claudeDir' | 'monitorRoot'>>;
  repo: Repo;
  projector: Projector;
  hub: Hub;
  token: string;
  registry?: RegistryWatcher;
  demo?: DemoSimulator;
  /** V0.4 project scanner; without it no inventory is kept. */
  scanner?: ScanService;
  /** V0.5 command center; without it no sessions can be started from the app. */
  delegations?: DelegationService;
  startedAt?: number;
  logger?: boolean;
}

const DAY = 24 * 60 * 60 * 1000;

export function buildSnapshot(deps: AppDeps, now = Date.now()): Snapshot {
  const { repo } = deps;
  const sessions = repo.listSessions(now - DAY);
  const agents = repo.listAgentsForSessions(sessions.map((s) => s.sessionId)).map(publicAgent);
  return {
    serverTime: now,
    health: buildHealth(deps),
    projects: repo.listProjects(),
    sessions,
    agents,
    blockers: repo.listBlockers(now - 60 * 60 * 1000),
    activities: repo.recentActivities(300),
    tasks: repo.listTasks(100),
    events: repo.recentEvents(100),
    inventories: repo
      .listProjects()
      .map((p) => repo.inventorySummary(p.id, deps.scanner?.isScanning(p.id) ?? false))
      .filter((x) => x !== null),
    rules: repo.allRules(),
    notes: repo.listNotes(),
    delegations: repo.listDelegations(50),
  };
}

export function buildHealth(deps: AppDeps): Health {
  return {
    ok: true,
    version: APP_VERSION,
    startedAt: deps.startedAt ?? 0,
    eventsTotal: deps.repo.eventCount(),
    lastHookEventAt: deps.repo.lastHookEventAt(),
    registry: { available: deps.registry?.available ?? false, liveSessions: deps.registry?.liveSessions ?? 0 },
    demoRunning: deps.demo?.running ?? false,
  };
}

function tokenMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  glb: 'model/gltf-binary',
  fbx: 'application/octet-stream',
  obj: 'text/plain; charset=utf-8',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { repo, projector, hub, config } = deps;
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 256 * 1024 });

  const allowedHosts = new Set([
    `127.0.0.1:${config.port}`,
    `localhost:${config.port}`,
    ...config.devOrigins.map((o) => new URL(o).host),
  ]);
  const allowedOrigins = new Set([`http://127.0.0.1:${config.port}`, `http://localhost:${config.port}`, ...config.devOrigins]);

  // Defend the loopback API against DNS rebinding and cross-site requests from other web pages.
  app.addHook('onRequest', async (req, reply) => {
    const host = req.headers.host ?? '';
    if (!allowedHosts.has(host)) return reply.code(421).send({ error: 'host not allowed' });
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) return reply.code(403).send({ error: 'origin not allowed' });
  });

  await app.register(fastifyWebsocket);

  // ---- ingest (hook emitter) ----
  app.post('/ingest', { bodyLimit: 64 * 1024 }, async (req, reply) => {
    if (!tokenMatches(req.headers['x-asm-token'], deps.token)) return reply.code(401).send();
    const parsed = IngestEventSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid event' });
    hub.push(projector.apply(parsed.data, 'hook'));
    return reply.code(204).send();
  });

  // ---- read API ----
  app.get('/api/health', async () => buildHealth(deps));
  app.get('/api/snapshot', async () => buildSnapshot(deps));
  app.get('/api/projects', async () => repo.listProjects());

  app.get<{ Params: { id: string } }>('/api/agents/:id', async (req, reply) => {
    const agent = repo.getAgent(req.params.id);
    if (!agent) return reply.code(404).send({ error: 'not found' });
    return {
      agent: publicAgent(agent),
      session: repo.getSession(agent.sessionId) ?? null,
      activities: repo.activitiesOfAgent(agent.agentId, 100),
      blockers: repo.blockersOfAgent(agent.agentId, 50),
    };
  });

  app.get<{ Querystring: { before?: string; limit?: string } }>('/api/events', async (req) => {
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 500);
    const before = req.query.before ? Number(req.query.before) : undefined;
    return repo.recentEvents(limit, before);
  });

  // ---- project registration (app DB only; never writes to the project folder) ----
  app.post<{ Body: { name?: unknown; rootPath?: unknown } }>('/api/projects', async (req, reply) => {
    const rootPath = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : '';
    const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim().slice(0, 80) : basename(rootPath);
    if (!rootPath || !isAbsolute(rootPath)) return reply.code(400).send({ error: 'rootPath must be an absolute path' });
    let isDir = false;
    try {
      isDir = statSync(rootPath).isDirectory();
    } catch {
      isDir = false;
    }
    if (!isDir) return reply.code(400).send({ error: 'rootPath is not an existing directory' });
    const norm = normalizePath(rootPath);
    if (repo.listProjects().some((p) => normalizePath(p.rootPath) === norm)) return reply.code(409).send({ error: 'already registered' });
    const project: Project = {
      id: randomUUID(),
      name,
      rootPath,
      citySeed: createHash('sha256').update(norm).digest().readUInt32BE(0),
      createdAt: Date.now(),
      isDemo: false,
      layout: await autoLayout(rootPath),
    };
    repo.insertProject(project);
    projector.reloadProjects();
    hub.push([{ entity: 'project', op: 'upsert', data: project }, ...projector.remapSessions()]);
    void deps.scanner?.scan(project);
    return reply.code(201).send(project);
  });

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    if (p.isDemo) return reply.code(400).send({ error: 'use DELETE /api/demo' });
    const gone: Delta[] = [
      ...repo.rulesForProject(p.id).map((r): Delta => ({ entity: 'rule', op: 'remove', id: r.id })),
      ...repo.listNotes().filter((x) => x.projectId === p.id).map((x): Delta => ({ entity: 'note', op: 'remove', id: x.id })),
      { entity: 'inventory', op: 'remove', id: p.id },
    ];
    repo.deleteProject(p.id);
    if (config.dataDir) void removeCustomOf(config.dataDir, p.id);
    projector.invalidateRules(p.id);
    hub.push([{ entity: 'project', op: 'remove', id: p.id }, ...gone, ...projector.remapSessions()]);
    return reply.code(204).send();
  });

  // ---- V0.4 project inventory (read-only scanner, ADR-031) ----
  app.post<{ Params: { id: string } }>('/api/projects/:id/scan', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    if (!deps.scanner) return reply.code(501).send({ error: 'scanner not available' });
    void deps.scanner.scan(p);
    return reply.code(202).send();
  });

  app.get<{ Params: { id: string }; Querystring: { department?: string; kind?: string; q?: string; limit?: string; offset?: string } }>(
    '/api/projects/:id/assets',
    async (req, reply) => {
      const p = repo.getProject(req.params.id);
      if (!p) return reply.code(404).send({ error: 'not found' });
      const department = (DEPARTMENT_IDS as readonly string[]).includes(req.query.department ?? '') ? (req.query.department as DepartmentId) : null;
      const kind = (ASSET_KINDS as readonly string[]).includes(req.query.kind ?? '') ? (req.query.kind as AssetKind) : null;
      const limit = Math.min(Math.max(Number(req.query.limit ?? 50) || 50, 1), 200);
      const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);
      return repo.queryAssets(p.id, { departmentId: department, kind, search: (req.query.q ?? '').slice(0, 200) || null, limit, offset });
    },
  );

  // Preview of one inventoried file: images, .glb/.fbx/.obj and audio only, never credentials,
  // never outside the project folder (symbolic links resolved), read-only stream.
  app.get<{ Params: { id: string }; Querystring: { path?: string } }>('/api/projects/:id/file', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p || p.isDemo) return reply.code(404).send({ error: 'not found' });
    const rel = req.query.path ?? '';
    const asset = rel ? repo.getAsset(p.id, rel) : undefined;
    if (!asset) return reply.code(404).send({ error: 'not in the inventory' });
    const type = previewType(asset.ext);
    if (!type) return reply.code(415).send({ error: 'no preview for this file type' });
    if (rel.split(/[\\/]/).some((seg) => seg === '..') || isSensitiveName(basename(rel))) return reply.code(403).send({ error: 'forbidden' });
    let file: string;
    try {
      const realRoot = await realpath(p.rootPath);
      file = await realpath(resolve(p.rootPath, rel));
      if (!isInside(file, realRoot)) return reply.code(403).send({ error: 'forbidden' });
      const st = await stat(file);
      if (!st.isFile()) return reply.code(404).send({ error: 'not found' });
      if (st.size > PREVIEW_MAX_BYTES) return reply.code(413).send({ error: 'file too large to preview' });
    } catch {
      return reply.code(404).send({ error: 'not found' });
    }
    reply
      .header('content-type', MIME[asset.ext] ?? 'application/octet-stream')
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox");
    return reply.send(createReadStream(file));
  });

  if (config.dataDir) registerShowcaseRoutes(app, { repo, dataDir: config.dataDir });

  // ---- ADR-038: room layout (rooms = project folders) ----
  app.get<{ Params: { id: string } }>('/api/projects/:id/folders', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p || p.isDemo) return reply.code(404).send({ error: 'not found' });
    return listFolders(p.rootPath);
  });
  app.put<{ Params: { id: string } }>('/api/projects/:id/layout', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p || p.isDemo) return reply.code(404).send({ error: 'not found' });
    const parsed = RoomLayoutSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid layout' });
    const bad = await checkLayoutFolders(p, parsed.data);
    if (bad) return reply.code(400).send({ error: bad });
    hub.push(applyLayout(repo, projector, p, parsed.data));
    void deps.scanner?.scan(p);
    return parsed.data;
  });
  app.post<{ Params: { id: string } }>('/api/projects/:id/layout/auto', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p || p.isDemo) return reply.code(404).send({ error: 'not found' });
    const layout = await autoLayout(p.rootPath);
    hub.push(applyLayout(repo, projector, p, layout));
    void deps.scanner?.scan(p);
    return layout;
  });

  // ---- V0.4 per-project department rules ----
  app.get('/api/rules/defaults', async () => DEFAULT_PATH_RULES);
  app.get<{ Params: { id: string } }>('/api/projects/:id/rules', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    return repo.rulesForProject(p.id);
  });
  app.put<{ Params: { id: string } }>('/api/projects/:id/rules', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    const parsed = RulesReplaceSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'invalid rules' });
    const before = repo.rulesForProject(p.id);
    const now = Date.now();
    const rules: DepartmentRule[] = parsed.data.rules.map((r, i) => ({ id: randomUUID(), projectId: p.id, priority: i, pattern: r.pattern, departmentId: r.departmentId, createdAt: now }));
    repo.replaceRules(p.id, rules);
    projector.invalidateRules(p.id);
    hub.push([
      ...before.map((r): Delta => ({ entity: 'rule', op: 'remove', id: r.id })),
      ...rules.map((r): Delta => ({ entity: 'rule', op: 'upsert', data: r })),
    ]);
    deps.scanner?.reclassify(p);
    return rules;
  });
  app.post<{ Params: { id: string } }>('/api/projects/:id/rules/test', async (req, reply) => {
    const p = repo.getProject(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    const parsed = RuleTestSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid request' });
    const rules = parsed.data.rules
      ? parsed.data.rules.map((r, i) => ({ id: `draft-${i}`, projectId: p.id, priority: i, pattern: r.pattern, departmentId: r.departmentId, createdAt: 0 }))
      : repo.rulesForProject(p.id);
    let rel = parsed.data.path.replace(/\\/g, '/');
    if (isAbsolute(parsed.data.path)) rel = isInside(rel, p.rootPath) ? rel.slice(normalizePath(p.rootPath).length + 1) : rel;
    return explainPath(rel, rules);
  });

  // ---- V0.5 command center (ADR-033): Director-confirmed Claude Code sessions ----
  app.post('/api/delegations', async (req, reply) => {
    if (!deps.delegations) return reply.code(501).send({ error: 'command center not available' });
    const parsed = DelegationCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      const confirmMissing = parsed.error.issues.some((i) => i.path[0] === 'confirm');
      return reply.code(400).send({ error: confirmMissing ? 'the start must be confirmed by the Director' : 'invalid order' });
    }
    const p = repo.getProject(parsed.data.projectId);
    if (!p) return reply.code(404).send({ error: 'unknown project' });
    if (p.isDemo) return reply.code(400).send({ error: 'demo projects have no folder to work in' });
    try {
      if (!statSync(p.rootPath).isDirectory()) throw new Error('not a folder');
    } catch {
      return reply.code(400).send({ error: 'the project folder does not exist' });
    }
    if (!deps.delegations.canStart()) return reply.code(409).send({ error: 'two sessions are already running; stop one first' });
    const d = deps.delegations.start(p, parsed.data);
    repo.insertAudit({
      at: d.createdAt,
      action: 'delegation.start',
      projectId: p.id,
      delegationId: d.id,
      detail: JSON.stringify({ folder: p.rootPath, mode: d.mode, departmentId: d.departmentId, order: d.order }),
    });
    return reply.code(201).send(d);
  });
  app.get('/api/delegations', async () => repo.listDelegations(200));
  app.get<{ Params: { id: string } }>('/api/delegations/:id', async (req, reply) => {
    const d = repo.getDelegation(req.params.id);
    if (!d) return reply.code(404).send({ error: 'not found' });
    return { delegation: d, events: repo.delegationEvents(d.id) };
  });
  app.post<{ Params: { id: string } }>('/api/delegations/:id/stop', async (req, reply) => {
    const d = repo.getDelegation(req.params.id);
    if (!d) return reply.code(404).send({ error: 'not found' });
    if (!deps.delegations?.stop(d.id)) return reply.code(409).send({ error: 'not running' });
    repo.insertAudit({ at: Date.now(), action: 'delegation.stop', projectId: d.projectId, delegationId: d.id, detail: '{}' });
    return reply.code(202).send();
  });
  app.delete<{ Params: { id: string } }>('/api/delegations/:id', async (req, reply) => {
    const d = repo.getDelegation(req.params.id);
    if (!d) return reply.code(404).send({ error: 'not found' });
    if (deps.delegations?.isRunning(d.id)) return reply.code(409).send({ error: 'stop the session first' });
    repo.deleteDelegation(d.id);
    repo.insertAudit({ at: Date.now(), action: 'delegation.delete', projectId: d.projectId, delegationId: d.id, detail: '{}' });
    hub.push([{ entity: 'delegation', op: 'remove', id: d.id }]);
    return reply.code(204).send();
  });
  app.get<{ Querystring: { limit?: string } }>('/api/audit', async (req) => repo.listAudit(Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 500)));

  // ---- V1.0 settings, export, purge, monitor plugin (ADR-034) ----
  registerSettingsRoutes(app, {
    repo,
    dataDir: config.dataDir,
    dbPath: config.dbPath,
    claudeDir: config.claudeDir,
    monitorRoot: config.monitorRoot,
    version: APP_VERSION,
    beforePurge: () => {
      deps.demo?.stop();
      deps.delegations?.stopAll();
    },
    afterPurge: () => {
      projector.reloadProjects();
      hub.broadcastSnapshot(buildSnapshot(deps));
    },
    snapshot: () => buildSnapshot(deps),
  });

  // ---- V0.4 Director notes (task board) ----
  app.post('/api/notes', async (req, reply) => {
    const parsed = NoteCreateSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid note' });
    if (parsed.data.projectId && !repo.getProject(parsed.data.projectId)) return reply.code(400).send({ error: 'unknown project' });
    const now = Date.now();
    const note: Note = { id: randomUUID(), projectId: parsed.data.projectId, departmentId: parsed.data.departmentId, text: parsed.data.text, status: 'open', createdAt: now, updatedAt: now };
    repo.upsertNote(note);
    hub.push([{ entity: 'note', op: 'upsert', data: note }]);
    return reply.code(201).send(note);
  });
  app.patch<{ Params: { id: string } }>('/api/notes/:id', async (req, reply) => {
    const prev = repo.getNote(req.params.id);
    if (!prev) return reply.code(404).send({ error: 'not found' });
    const parsed = NoteUpdateSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid note' });
    const note: Note = { ...prev, ...parsed.data, departmentId: parsed.data.departmentId === undefined ? prev.departmentId : parsed.data.departmentId, updatedAt: Date.now() };
    repo.upsertNote(note);
    hub.push([{ entity: 'note', op: 'upsert', data: note }]);
    return note;
  });
  app.delete<{ Params: { id: string } }>('/api/notes/:id', async (req, reply) => {
    if (!repo.getNote(req.params.id)) return reply.code(404).send({ error: 'not found' });
    repo.deleteNote(req.params.id);
    hub.push([{ entity: 'note', op: 'remove', id: req.params.id }]);
    return reply.code(204).send();
  });

  // ---- demo mode ----
  app.post<{ Body: { scale?: unknown } | undefined }>('/api/demo/start', async (req, reply) => {
    if (!deps.demo) return reply.code(501).send();
    const scale = req.body?.scale === 'large' ? 'large' : 'small';
    hub.push(deps.demo.start(1200, scale));
    hub.push([{ entity: 'health', op: 'upsert', data: buildHealth(deps) }]);
    for (const p of repo.listProjects()) if (p.isDemo) void deps.scanner?.scan(p);
    return reply.code(204).send();
  });
  app.post('/api/demo/stop', async (_req, reply) => {
    if (!deps.demo) return reply.code(501).send();
    hub.push(deps.demo.stop());
    hub.push([{ entity: 'health', op: 'upsert', data: buildHealth(deps) }]);
    return reply.code(204).send();
  });
  app.delete('/api/demo', async (_req, reply) => {
    if (!deps.demo) return reply.code(501).send();
    deps.demo.clear();
    hub.broadcastSnapshot(buildSnapshot(deps));
    return reply.code(204).send();
  });

  // ---- live updates ----
  app.get('/ws', { websocket: true }, (socket) => {
    hub.add(socket, buildSnapshot(deps));
    socket.on('close', () => hub.remove(socket));
    socket.on('error', () => hub.remove(socket));
  });

  // ---- built web client (production) ----
  if (existsSync(config.webDistDir)) {
    await app.register(fastifyStatic, { root: config.webDistDir, prefix: '/' });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api') && !req.url.startsWith('/ingest')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'not found' });
    });
  }

  return app;
}
