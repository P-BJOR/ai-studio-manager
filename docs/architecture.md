# AI Studio Manager: Architecture

Status: **ACCEPTED** at Gate 0 (2026-11-29). Later changes are recorded in `decision-log.md` (ADR-012 onwards).

## 1. Purpose

A standalone local application that shows real AI-first game development activity as a 3D AI game-studio campus (modern, technological, game-inspired; ADR-027). It is a functional tool first and a visualization second.

- **Project → Studio building** on its own island (called a "city" in code and data). One per registered game project; the unassigned district is the reception island. Footbridges connect the islands (ADR-028).
- **Department → Room** in the horseshoe-shaped studio (13 departments): headquarters at the base (Director's office with the Main Chat), art and content rooms on the west arm, design and tech rooms on the east arm.
- **Claude Code session or subagent → Worker** who walks to the room it is working in; agents without a task gather at the fountain in the courtyard park outside the main door; subagents are assistants who follow their agent.
- The **Director** (the user) inspects projects, departments, agents, tasks, assets and blockers, and later issues commands.

## 2. System overview

```
 Claude Code sessions (Desktop Code tab, CLI, IDE)       ── unchanged, unaware of the app
   │  async command hooks (monitor plugin, exit 0, no stdout)
   ▼
 emit.mjs ── sanitize ──► POST 127.0.0.1:47821/ingest ──(fail)──► spool.jsonl
                                    │
 ┌──────────────────────────────────▼────────────────────────────────────┐
 │ apps/server  (Node 26, Fastify, node:sqlite)                          │
 │  Ingest → Normalizer → Event store (append-only)                      │
 │                       → Projector: sessions, agents, activity,        │
 │                         departments, blockers, tasks (state tables)   │
 │  Registry watcher (~/.claude/sessions/*.json, read-only, inferred)    │
 │  Project scanner (read-only, registered roots, assets metadata)       │
 │  REST API (/api/*)  +  WebSocket (/ws) snapshot + deltas              │
 └──────────────────────────────────┬────────────────────────────────────┘
                                    │ ws://127.0.0.1:47821/ws
 ┌──────────────────────────────────▼────────────────────────────────────┐
 │ apps/web  (React 19, TypeScript, Vite, React Three Fiber, Zustand)    │
 │  Data layer (store fed by WS)  ─►  2D panels (Ops view)               │
 │                                ─►  3D Campus (studios, rooms,        │
 │                                    workers, blocker beacons)          │
 └───────────────────────────────────────────────────────────────────────┘
 V1.0: apps/desktop (Electron shell, ADR-034) shows apps/web and runs the server as a sidecar
       under Electron's own Node; tray icon, optional start with Windows, NSIS per-user installer.
```

Design rules:

1. **One-way observation.** Claude Code never depends on the app. If the app is closed, Claude Code behaves exactly as before and events wait in the spool.
2. **Event sourcing.** Raw sanitized events are stored append-only. All state (who is where, what is blocked) is a rebuildable projection. Projection rules can change without losing history.
3. **The server owns the truth; the client only renders.** The 3D scene is a pure function of projected state plus animation time. It has no business logic.
4. **2D before 3D.** Every fact shown in 3D is also reachable in a plain 2D panel, which serves as the testable, accessible baseline.

## 3. Technology evaluation

| Proposed | Decision | Reasoning |
|---|---|---|
| React + TypeScript | **Adopt** | Standard, typed, large ecosystem. Strict TS across all packages. |
| Three.js vs React Three Fiber | **Adopt R3F (+ drei), with raw Three.js where needed** | R3F maps React state to the scene declaratively. That fits "the scene is a function of state". Hot paths (agent movement, instancing) use refs and `useFrame` without React re-renders. |
| Node.js backend | **Adopt (Node 26, Fastify)** | Same language as the client, shared schemas. Fastify is fast and has first-class schema validation. |
| WebSocket | **Adopt (`@fastify/websocket` / `ws`)** | Server pushes a snapshot on connect, then deltas. Loopback only. |
| SQLite | **Adopt, via built-in `node:sqlite`** | Zero native compilation. MSVC Build Tools are not installed, so `better-sqlite3` would need prebuilt binaries. WAL mode. Verified working on this machine (SQLite 3.54.1). |
| Claude Code hooks | **Adopt, packaged as a Claude Code plugin** | Documented, real time, works in Desktop sessions. A plugin keeps all hook config out of `settings.json` except one `enabledPlugins` line, and is removed cleanly. |
| Blender | **Adopt from V0.2** | Original assets exported as glTF binary (`.glb`) with meshopt compression. Primitive placeholder geometry until then. |
| Tauri | **Keep as the V1.0 target, decide at the V0.5 gate** | Small binary, WebView2 already installed. Costs: Rust + MSVC install, and the Node server must ship as a sidecar (Node SEA). Alternative: Electron (no Rust, about 150 MB). The architecture keeps the server as a separate process, so either shell works. |
| Additional | Zod (shared schemas), Zustand (client state), Vitest (tests), Playwright (V0.2+ smoke tests), npm workspaces | npm is already installed; no extra package manager. |
| OpenTelemetry | **Optional, V0.3+** | For accurate token and cost metrics. Needs user-level `env` changes, so it requires separate approval. |

## 4. Data model (SQLite)

Every derived row carries **`provenance`**: `observed` | `inferred` | `demo`.

| Table | Key columns |
|---|---|
| `events` | `id`, `received_at`, `emitted_at`, `seq`, `session_id`, `agent_id`, `event_name`, `payload_json` (sanitized), `source` (`hook` / `registry` / `otel` / `demo`) |
| `projects` | `id`, `name`, `root_path`, `city_seed`, `created_at`, `is_demo` |
| `sessions` | `session_id`, `project_id`, `cwd`, `entrypoint`, `model`, `name`, `state`, `started_at`, `last_event_at`, `ended_at`, `provenance` |
| `agents` | `agent_id` (session id for the main agent), `session_id`, `parent_agent_id`, `agent_type`, `state`, `department_id`, `current_activity`, `provenance` |
| `activities` | `id`, `agent_id`, `tool_name`, `target_path`, `department_id`, `started_at`, `ended_at`, `ok`, `provenance` |
| `blockers` | `id`, `agent_id`, `kind` (`permission`, `idle_waiting`, `tool_failure_streak`, `stop_failure`, `stale`), `opened_at`, `closed_at`, `provenance` |
| `tasks` | `id`, `session_id`, `subject`, `status`, `created_at`, `completed_at` |
| `department_rules` (V0.4) | `id`, `project_id`, `priority`, `pattern` (glob on the project-relative path), `department_id`, `created_at` |
| `assets` (V0.4) | `project_id`, `path`, `kind`, `ext`, `size`, `mtime`, `department_id`, `provenance` |
| `scans` (V0.4) | `project_id`, `started_at`, `finished_at`, `files`, `bytes`, `truncated`, `error`, `provenance` |
| `delegations` (V0.5) | `id`, `project_id`, `department_id`, `order_text`, `mode` (plan / edit), `status`, `session_id`, `created_at`, `started_at`, `ended_at`, `exit_code`, `result_text`, `turns`, `error` |
| `delegation_events` (V0.5) | `id`, `delegation_id`, `seq`, `at`, `kind`, `text` (scrubbed, capped), `tool` |
| `audit_log` (V0.5) | `id`, `at`, `action`, `project_id`, `delegation_id`, `detail` (append-only) |
| `notes` (V0.4) | `id`, `project_id`, `department_id`, `text`, `status`, `created_at`, `updated_at` (Director notes, app database only) |

**Agent state machine** (observed transitions, with inferred fallbacks):

```
offline ─SessionStart→ idle ─UserPromptSubmit→ thinking ─PreToolUse→ working(tool)
working ─PostToolUse→ thinking   working ─PermissionRequest→ waiting_for_director (blocker)
thinking ─Stop→ idle   any ─StopFailure→ error (blocker)   any ─SessionEnd→ offline
no event for 10 min and registry pid gone → offline (inferred)   registry status=busy without hooks → working (inferred)
```

## 5. Project and department mapping

- **Session → Project:** the longest registered `root_path` that is a prefix of `cwd`. Unknown cwds go to an "Unassigned" district and the Director can register them with one click. Registration is stored in the app DB, **never in the game project**.
- **Activity → Department:** ordered rules, first match wins. Defaults ship with the app and can be overridden per project:
  - path globs, e.g. `**/Scripts/**/*.cs` → Gameplay Programming, `**/Characters/**` → Characters, `**/*.vfx|**/VFX/**` → VFX, `**/UI/**|*.uxml|*.uss` → UI, `**/Tests/**` → QA, `**/Lore/**|*.md` in a lore folder → World and Lore
  - agent type, e.g. a `qa-*` subagent → QA
  - fallback → Studio Headquarters (planning, chat, unknown)
- The mapping result is stored with `provenance=inferred`, because it is a heuristic. The fact that a tool touched a path is `observed`.

## 6. Interfaces

- `POST /ingest` (hook emitter). Header `X-ASM-Token` holds a random token from the app data directory. Body is a sanitized event. Response 204.
- `GET /api/health`, `/api/projects`, `/api/projects/:id/city`, `/api/sessions`, `/api/agents/:id`, `/api/blockers`, `/api/events?cursor=` (paged)
- `WS /ws`: `{type:"snapshot", state}` on connect, then `{type:"delta", entity, op, data, provenance}`
- `POST /api/demo/seed` and `DELETE /api/demo`: demo data lives in an `is_demo` project and is always labelled.
- V0.4 (ADR-031): `POST /api/projects/:id/scan`, `GET /api/projects/:id/assets` (paged, filters), `GET /api/projects/:id/file` (read-only preview of an inventoried media file), `GET/PUT /api/projects/:id/rules`, `POST /api/projects/:id/rules/test`, `GET /api/rules/defaults`, `POST/PATCH/DELETE /api/notes`. Deltas: `inventory`, `rule`, `note`.
- V0.5 (ADR-033): `POST /api/delegations` (requires `confirm: true` from the app's confirmation dialog), `GET /api/delegations`, `GET /api/delegations/:id`, `POST /api/delegations/:id/stop`, `DELETE /api/delegations/:id`, `GET /api/audit`. Deltas: `delegation`, `delegationEvent`.

All endpoints bind to `127.0.0.1` only. No CORS for foreign origins.

## 7. Security and privacy

- Runtime data lives in `%LOCALAPPDATA%\AIStudioManager\` (db, spool, token, logs). Nothing is sent off the machine.
- The emitter drops all content fields (see `monitoring-research.md`). The server re-validates with Zod and rejects unknown fields.
- Never read `.credentials.json`, `~\.claude.json`, the Desktop app's data, or transcripts (unless a future opt-in is approved).
- Monitored game projects are **read-only** to the app. Writing to them (V0.5 delegation) requires explicit Director authorization per action, with an audit log entry.
- Installing or removing the monitor plugin is done by the Director, or by Claude with explicit approval. `settings.json` is backed up first.

## 8. Performance budgets (GTX 1650-class GPU, 8 GB RAM)

- Hook emitter: under 150 ms wall time, async, never blocking.
- Server: under 150 MB RSS; ingest at 200 events/s or more; WS delta latency under 100 ms.
- Client: 60 fps at 1080p with 13 buildings × 3 cities and 20 agents; under 150 draw calls (instancing); GPU memory under 512 MB; textures 1K max with shared atlases.
- Rendering pauses (frameloop `demand`) when the window is hidden.

## 9. Folder structure

```
AI Studio Manager/
├─ CLAUDE.md                     Master instructions for Claude
├─ README.md
├─ package.json                  npm workspaces root (scripts: dev, build, test, lint)
├─ tsconfig.base.json
├─ .gitignore  .editorconfig
├─ docs/
│  ├─ architecture.md            This document
│  ├─ environment.md             Reference hardware and toolchain
│  ├─ monitoring-research.md     Claude Code monitoring options and decisions
│  ├─ roadmap.md                 Milestones V0.1 → V1.0
│  ├─ mvp.md                     MVP scope and acceptance criteria
│  ├─ v0.1-verification.md       V0.1 verification report
│  ├─ v0.2-verification.md       V0.2 verification report (v0.3 ... v1.0 likewise)
│  ├─ user-guide.md              Installing and using the desktop app
│  ├─ privacy.md                 Privacy statement
│  └─ decision-log.md            ADR-style decision record
├─ apps/
│  ├─ server/                    Node collector, projector, REST + WS, SQLite
│  │  ├─ src/{ingest,store,projector,registry,demo}/ + app.ts, hub.ts, main.ts
│  │  └─ test/
│  ├─ web/                       React + R3F client
│  │  └─ src/{data,panels,ui,world}/  (world/ = R3F city: model, buildings, agents, labels, camera)
│  └─ desktop/                   (V1.0) Electron shell: main.mjs, preload.cjs, vite.server.config.ts (server bundle),
│                                 tools/ (icon, resources), electron-builder config in package.json; build/ and dist/ are generated
├─ packages/
│  ├─ shared/                    Types, department ids, provenance; Zod schemas under @asm/shared/schema
│  ├─ monitor-plugin/            Claude Code plugin
│  │  ├─ .claude-plugin/plugin.json
│  │  ├─ hooks/hooks.json
│  │  ├─ scripts/emit.mjs, lib.mjs  Zero-dependency sanitizing emitter
│  │  └─ test/
│  └─ world-kit/                 Studio blueprint, floor grid, walls/doors, path finding, campus plan (pure TS, tested)
├─ .claude-plugin/marketplace.json  Local marketplace listing the monitor plugin
├─ .claude/launch.json          Dev preview configuration
├─ e2e/                         Playwright smoke test (playwright.config.ts at the root)
├─ assets/
│  ├─ blender/                   Source .blend files (Git LFS later if large)
│  ├─ export/                    .glb exports consumed by apps/web
│  └─ ASSET_MANIFEST.md          Origin and licence of every asset
└─ tools/
   ├─ install-monitor.mjs        Guided plugin install / uninstall with settings backup
   └─ dev.mjs                    Runs server + Vite together (demo traffic is generated in the server, ADR-013)
```
