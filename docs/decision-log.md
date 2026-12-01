# Decision Log

Format: one entry per decision. Status: `Proposed` → `Accepted` / `Rejected` / `Superseded by ADR-xxx`. Never delete entries; supersede them.

---

### ADR-001: Hooks via a Claude Code plugin as the primary monitoring source
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Context:** We need real-time, multi-session activity from Desktop and CLI sessions without affecting them or editing user settings heavily.
- **Decision:** A local plugin `ai-studio-monitor` registers async command hooks that run a zero-dependency Node emitter. It exits 0, prints no stdout, and drops content fields.
- **Alternatives:** HTTP hooks (rejected: synchronous, adds latency); transcripts (rejected: undocumented format, full content); status line (rejected: takes over the user's status line); OTel only (rejected as primary: 5-60 s latency, no tool targets by default).
- **Consequences:** Requires one approved plugin install. Hooks may take effect only in new sessions.

### ADR-002: Session registry as an inferred secondary source
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Decision:** Poll `~\.claude\sessions\*.json` read-only for liveness, busy/idle and session name. All data from it is marked `inferred`. Missing or changed fields are tolerated.
- **Consequences:** May break after Claude Code updates without notice; the app must degrade to hooks only.

### ADR-003: Built-in `node:sqlite` instead of `better-sqlite3`
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Context:** MSVC Build Tools are not installed; native modules are a packaging risk.
- **Decision:** Use `node:sqlite` (verified on Node 26.13.1) behind a thin repository layer, so we can swap later.

### ADR-004: Event sourcing with provenance on every derived fact
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Decision:** Store sanitized raw events append-only. State tables are projections. Every row has `provenance` ∈ {observed, inferred, demo}.
- **Consequences:** Rules can be reprocessed later. The DB grows over time, so retention is configurable (default 30 days of raw events).

### ADR-005: React Three Fiber for the 3D world
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Decision:** Use R3F + drei; imperative Three.js inside `useFrame` for hot paths; instancing for repeated meshes.
- **Alternatives:** Raw Three.js (more boilerplate, and we would hand-write state sync); Babylon.js (heavier, less React-native).

### ADR-006: npm workspaces monorepo
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Decision:** `apps/*` and `packages/*` under npm workspaces. No extra package manager.

### ADR-007: Desktop shell (Tauri vs Electron)
- **Status:** Decided by the Director on 2026-12-01: **Electron** (built in V1.0). No new toolchain is needed (Node is already installed); the larger installer (~150 MB) is accepted. Tauri would need Rust and MSVC Build Tools.
- **Notes:** Tauri requires installing Rust and MSVC and bundling Node as a sidecar. Electron needs nothing new but is larger. The server stays a separate process to keep both options open.

### ADR-008: Monitored projects are read-only
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Decision:** All app metadata (project registration, rules, notes) lives in the app DB. Any write to a game project requires explicit per-action Director authorization and an audit log entry.

### ADR-009: Privacy defaults
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Decision:** No prompt, response, tool output, full shell command or transcript content is stored. Never touch credentials or Desktop app data. Loopback only, token-protected ingest. OTel (if enabled later) keeps the default redaction and strips `user.email` on ingest.

### ADR-010: Runtime data location
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Decision:** `%LOCALAPPDATA%\AIStudioManager\` holds `asm.db`, `spool.jsonl`, `ingest.token` and `logs\`. The repository never contains runtime data.

### ADR-011: Default port 47821, loopback only
- **Status:** Accepted (Gate 0, 2026-11-29)
- **Decision:** Server listens on `127.0.0.1:47821`. Configurable; the emitter reads the port from the runtime data directory.

---

## Decisions made during V0.1

### ADR-012: Run the server's TypeScript directly with Node type stripping
- **Status:** Accepted (2026-11-29)
- **Decision:** The server runs `node src/main.ts` on Node 26 with no build step or `tsx`. Code is limited to erasable TS syntax (`erasableSyntaxOnly`: no enums, namespaces or parameter properties). Imports use `.ts` extensions.
- **Consequences:** Simple dev loop (`node --watch`). For V1.0 packaging, either bundle or keep a Node sidecar (ADR-007).

### ADR-013: Demo simulator lives inside the server
- **Status:** Accepted (2026-11-29). Supersedes the `tools/demo-scenario.mjs` idea in `architecture.md`.
- **Decision:** `apps/server/src/demo/simulator.ts` writes events with source `demo` straight into the projector. The demo project uses a `demo://` root, so demo sessions can never map to a real project, and `DELETE /api/demo` wipes them completely.
- **Reason:** Posting demo traffic through `/ingest` would store it as `hook` (observed) data.

### ADR-014: Zod schemas behind a `@asm/shared/schema` subpath
- **Status:** Accepted (2026-11-29)
- **Decision:** `@asm/shared` (the browser-safe entry) exports types and constants only. The server imports `IngestEventSchema` from `@asm/shared/schema`. This keeps Zod out of the web bundle (332 kB → 240 kB).

### ADR-015: Emitter uses `node:http`, not `fetch`
- **Status:** Accepted (2026-11-29)
- **Decision:** Loading undici for `fetch` cost about 50 ms per hook process on Windows. The emitter uses `node:http` with a 300 ms timeout. Measured median: 84 ms per hook (bare Node startup: 45 ms).

### ADR-016: Toolchain versions
- **Status:** Accepted (2026-11-29)
- **Decision:** TypeScript 7, Vite 8 + `@vitejs/plugin-react` 6, Vitest 5, Fastify 5 (+ `@fastify/websocket` 11, `@fastify/static` 11), Zod 4, React 19, Zustand 5. `npm audit`: 0 vulnerabilities (`@fastify/static` was raised from 8 to 11 to clear advisories).

### ADR-017: Registry as the safety net for lost exit hooks
- **Status:** Accepted (2026-11-29)
- **Context:** In headless `claude -p` runs, async `Stop`/`SessionEnd` hooks can be lost when the process exits.
- **Decision:** Sessions that disappear from the registry, or are silent for 10 minutes, are ended as `inferred`. A later real event revives them.

### ADR-018: Loopback API hardening
- **Status:** Accepted (2026-11-29)
- **Decision:** Every request must carry an allowed `Host` (127.0.0.1/localhost on the app or Vite port) to block DNS rebinding. Requests with a foreign `Origin` are refused to block cross-site requests from web pages. `/ingest` additionally needs the token from `%LOCALAPPDATA%\AIStudioManager\ingest.token`.

### ADR-019: Remote permission approvals via a separate synchronous hook plugin
- **Status:** Proposed; deferred to V0.5 by the Director (2026-11-29), then **left out of V0.5** by the Director (2026-12-01) and moved to a later milestone. See `docs/proposals/remote-approvals.md`.
- **Context:** The Director wants to answer permission prompts from AI Studio Manager. Async monitor hooks cannot return decisions.
- **Proposal:** A separate opt-in plugin `ai-studio-approvals` with a synchronous `PermissionRequest` hook. It long-polls the app and returns allow/deny only on an explicit Director decision; in every other case it returns no decision. One-time decisions only. Request details are held in memory only (a scoped exception to ADR-009). Each decision is audited. A spike (S1-S4) must confirm Desktop dialog behaviour first.

---

## Decisions made during V0.2

### ADR-020: Own world-label layer instead of drei `<Html>`
- **Status:** Accepted (2026-11-29)
- **Context:** drei `<Html>` (v10.7) creates a separate React root per label. With React 19 its re-mount races with the deferred unmount of the previous root, and the labels stay empty.
- **Decision:** All world labels are ordinary elements in one overlay (`apps/web/src/world/labels.tsx`). A single `useFrame` projects anchors to screen space, scales them by distance, and switches to a compact form when far away. Hover state is shared through a small store.
- **Consequences:** Faster (no React root per label); labels never occlude 3D geometry (accepted for V0.2).

### ADR-021: Same department layout in every city
- **Status:** Accepted (2026-11-29)
- **Decision:** Department slots are fixed relative to the city center (HQ at the center, core departments in ring 1, specialists in ring 2, warehouse on the edge). The project seed only affects cosmetics (tile variation, accent hue), so the Director learns one map, as in a Civilization city screen.

### ADR-022: Playwright with the installed Microsoft Edge
- **Status:** Accepted (2026-11-29)
- **Decision:** `@playwright/test` with `channel: 'msedge'`, so no Playwright browser download is needed. The smoke test runs its own server on port 47901 with a temporary data dir and an empty Claude config dir, so it never touches real data.

### ADR-023: Bloom on by default, user-switchable; budget measured by an in-app probe
- **Status:** Accepted (2026-11-29)
- **Decision:** `@react-three/postprocessing` Bloom (mipmap blur) gives the neon look. A toolbar toggle turns it off. A performance probe (fps, draw calls including post passes, triangles, GPU name) is available in the toolbar and on `window.__asmPerf` for tests.

### ADR-024: Lazy-loaded 3D bundle
- **Status:** Accepted (2026-11-29)
- **Decision:** `WorldView` (three.js, R3F, drei, postprocessing; about 1.1 MB) is a dynamic import. The 2D Ops view loads without it.

### ADR-025: Blender asset kit with a body/neon naming contract and runtime materials
- **Status:** Accepted (2026-11-29)
- **Decision:** Assets are authored in `assets/blender/asm_kit_v1.blend` and exported as small `.glb` kits (tiles, buildings). Each asset has `_body` and `_neon` meshes. The app uses only their geometry: bodies get the app material, and neon is tinted at runtime (city colour for tiles, status colour for buildings). Missing assets fall back to primitives per department, so assets can be delivered gradually.
- **Consequences:** No textures or UVs needed (small files, no texture memory). Status and city colours stay data-driven. Loading happens outside the canvas, so labels know the real building heights.

### ADR-026: City base colour from a fixed palette in creation order
- **Status:** Accepted (2026-11-29, Director request)
- **Decision:** Cities take colours from an 8-hue palette by stable order (real projects by creation time, then demo projects). Amber and red are excluded (reserved for blocked/error); the unassigned district is neutral slate. A user-chosen colour per project can come with project settings in V0.4.

## Decisions made during V0.3

### ADR-027: Studio campus visual theme (replaces the cyberpunk city)
- **Status:** Accepted (2026-11-30, Director request). Amends ADR-021 and ADR-023; ADR-025's `_body`/`_neon` contract stays, with `_neon` now meaning accent and status trim.
- **Context:** The Director wants the world to read as a physical, modern and technological, game-inspired AI game-studio campus instead of a neon city on hex platforms. It is a visual redesign only: server, API, schemas, store, panels, camera controls and interactions are unchanged.
- **Decision:**
  - Each project is one studio building with the same floor plan, defined as an ASCII blueprint in `@asm/world-kit` (`STUDIO_BLUEPRINT`): the headquarters wing at the top (Director's office with the Main Chat, conference, meeting, project management, planning, admin gallery), the central production hall in the middle with the agent lounge, and the 12 department rooms around it. HQ rooms all belong to the `hq` department; the Director's office is its main room.
  - Department rooms get campus names in 3D only (Programming, Mobs, Testing Laboratory, Design Studio, Asset Review, ...). `@asm/shared` department names and the 2D panels are unchanged. NPC work stays in the Character room (no new department); R&D is a decorative pavilion without status.
  - The hex platform grid is replaced by a square floor grid (1×1 cells). Walls lie on cell edges, doors are marked cells, and `findPath` walks the grid without crossing walls. Hex math stays in the package as a utility.
  - Studios stand in rows of three along a central boulevard (`campusCenters`); the unassigned district becomes the reception pavilion on the boulevard.
  - Agents without a task (`idle`) gather in the lounge instead of at HQ. Department and HQ statuses are computed exactly as before.
  - Daylight lighting with soft sun shadows; Bloom stays switchable but is off by default.
- **Consequences:** Rendering is rewritten (`world/campus/*`); the V0.2 hex tile and neon building kits and the V0.3 creatures are no longer loaded (the files stay in the repository; tag `backup/cyberpunk-v0.3-part1` holds the last neon version). Remaining V0.3 Blender work becomes the campus kit and a human worker rig.

### ADR-028: Horseshoe studios on islands, fountain park for idle agents
- **Status:** Accepted (2026-11-30, Director request). Refines ADR-027.
- **Decision:**
  - Every project studio stands on its own island, with water between the islands and footbridges connecting neighbours, the reception island and the R&D island (`campusCenters`, `islandRect`).
  - The studio is a rectilinear horseshoe: headquarters at the base (Director's office with the Main Chat, conference, meeting, project management, planning, admin desks in the lobby), the art and content wing on the west arm (Asset Review, Characters & NPC, Mobs, Props, Buildings, Environment) and the design, tech and presentation wing on the east arm (Design Studio, Programming, UI, VFX, Animation Studio, Testing Laboratory). Related rooms are neighbours.
  - The main door of the lobby opens to the courtyard park between the arms. Agents without a task gather on a ring around the fountain there (`GATHER_RADIUS`); the central production hall and its lounge are gone.
- **Consequences:** Walking routes run from the rooms through the arm corridors and the lobby to the park. The studio footprint is 19 × 23 cells. There is no audio department; VFX is the closest match for "SFX".

### ADR-029: Camera mouse mapping and end doors
- **Status:** Accepted (2026-11-30, Director request). Supersedes the V0.2 mapping (left-drag pans).
- **Amended 2026-12-01 (Director request):** a selected agent is followed and kept in the centre after the fly-in; orbiting and zooming keep following; panning, the wheel press or another selection stops it.
- **Decision:** Left drag orbits, right drag pans, wheel zooms to the cursor. A wheel press picks the surface point under the cursor (raycast with a ground-plane fallback), glides the camera at the same angle and distance until that point is centred on screen (`moveTo`), and the drag orbits around it. A plain left click still selects. Both arms of the horseshoe get an end door (`=` in the blueprint) that opens to the park and to the island, so agents in the far rooms reach the fountain without walking round through the lobby.

### ADR-030: Blender campus kit, unique rooms and dressed workers
- **Status:** Accepted (2026-11-30, Director request).
- **Decision:**
  - A new Blender file `assets/blender/asm_campus_v1.blend` (scene **Kit**, generator script in the text block `asm_kit_lib.py`) holds the campus kit: a unique centrepiece for every department room and the Director's office, futuristic architecture (curved entrance canopy, floating crown over the Director's office, ribbed end-door pods, facade fins, bridge arches, park lamps) and two cherry blossom trees. Meshes carry vertex colours (COLOR_0); `_neon` parts are lit at runtime (centrepieces by room status, architecture in the studio colour).
  - One rigged office worker (12 bones; clips idle, walk, work, wait, alert) with three outfits: the art and content wing (west arm: shirt in the identity colour, canvas apron, beret), the design and tech wing (east arm: jacket in the identity colour, headset, visor, backpack), and the HQ lead (white long coat, gold trim and epaulettes, identity-colour sash), worn only by the main agent of headquarters, drawn 1.25 × larger. Assistants (subagents) wear their wing's outfit at 0.8 ×. The outfit follows the agent's department, also while it rests at the fountain.
  - The base body is merged into each outfit at load, so a worker stays at two draw calls. Trees are instanced (one draw call per tree model). Procedural geometry remains the fallback when a kit file is missing (`?kit=0` forces it).
- **Amended 2026-12-01 (Director request):** the HQ lead now wears a long white open coat with black edges (front openings, lapels, hem, cuffs), a burgundy shirt, a white military officer cap with a black band and visor, black trousers and white shoes with black soles (readable on the white floors). Only the small cap badge takes the studio identity colour.
- **Consequences:** Two new assets: `campus_kit_v1.glb` (about 1 MB) and `workers_v1.glb` (about 0.4 MB, 0.5 MB after the lead redesign). Measured by the Director on the GTX 1650: procedural campus 144 fps without demo and 130–144 fps with the demo; with this kit (rigged workers, instanced cherry trees) 138–144 fps with the demo running.

## Decisions made during V0.4

### ADR-031: Read-only project scanner, inventory, previews, task board and rule editor
- **Status:** Accepted (2026-11-30, V0.4 started by the Director).
- **Decision:**
  - **Scanner** (`apps/server/src/scanner`): walks each registered project folder with `readdir`/`lstat` only. It never opens file contents, never follows symbolic links and never writes. It skips cache and tool folders (`.git`, `node_modules`, Unity `Library`/`Temp`/`Obj`/`Logs`/`UserSettings`, `Build(s)`, Unreal `Saved`/`Intermediate`, ...), Unity `.meta` files and every file name that may hold credentials (`.env*`, keys, certificates, `*secret*`, `*token*`, `*credential*`, ...). Limit 200 000 files per project (marked `truncated`). Scans run at start-up, on registration, every 10 minutes and on request (Rescan); one scan per project at a time, yielding to the event loop between folders.
  - **Inventory** (migration 2: `assets`, `scans`): path, kind (from the extension), size and modification time are `observed`; the department comes from the path rules and is `inferred`. Snapshots and deltas carry a per-project summary (counts per department and kind, newest files); the full list is paged over `GET /api/projects/:id/assets`. Demo projects get a generated inventory labelled `demo`.
  - **Previews**: `GET /api/projects/:id/file` streams one file only if it is in the inventory, has a preview type (png, jpg, gif, webp, bmp, glb, fbx, obj, wav, mp3, ogg), is not a credential name, resolves (after following links) inside the project folder and is at most 50 MB; responses are `no-store`, `nosniff` and sandboxed. Model thumbnails are drawn in the browser by one shared offscreen renderer; no thumbnail files are written anywhere.
  - **Department rules** (`department_rules`): ordered globs per project, checked before the built-in rules for both new activities and the inventory. Saving re-labels the stored inventory without reading the disk; activities already recorded keep their department. A test endpoint explains which rule decides a path, also for unsaved rules.
  - **Task board**: Claude Code tasks (`TaskCreated`/`TaskCompleted`, observed) and Director notes (`notes`, app database only) on one board, filtered by the selected city. Notes are not facts about agents and carry no provenance badge.
  - **3D**: the Asset Review room shows the live inventory as crates on open racks (logarithmic fill, coloured by file kind) and the file count on its sign.
- **Consequences:** The app now reads project folders on its own schedule (still read-only). All write endpoints change the app database only. Inventory, rules and notes are deleted with their project, and demo ones with the demo data.

### ADR-032: The Director's office belongs to the HQ lead; general HQ work happens in the lobby
- **Status:** Accepted (2026-12-01, Director request). Refines ADR-028 and ADR-030 (placement only).
- **Decision:** The HQ lead (a main agent whose department is `hq`) always stands at the Main Chat table in the Director's office, also when idle. Other HQ work (planning, documents, tools that match no department, and agents without a department) gathers in the HQ lobby between the HQ rooms and the main door (`hqLobbyPosition`). Idle agents other than the lead still go to the fountain. Department statuses, counts and data are unchanged.

## Decisions made during V0.5

### ADR-033: Command center: Director-launched Claude Code sessions
- **Status:** Accepted (2026-12-01, Director decisions on V0.5 start).
- **Decision:**
  - The Director writes an order, picks a registered (non-demo) project and optionally a department, and chooses the permission mode per order: **Plan only** (`--permission-mode plan`, default, reads and plans, never edits) or **Edit files** (`--permission-mode acceptEdits`). Shell tools (Bash, PowerShell) are always disallowed for these sessions, because remote approvals are not part of V0.5. `bypassPermissions` is never used.
  - Every start needs an explicit confirmation in the app that shows the project folder, the mode and the order; the request carries `confirm: true`. This is the Director's per-action authorization required by CLAUDE.md hard rule 1. Starts, stops and transcript deletions go to an append-only audit log (`audit_log`).
  - The server runs `claude -p --output-format stream-json --verbose` in the project folder with the Director's existing login (no API key, no extra paid service), the order on stdin and a short system-prompt note naming the project and department. At most two delegations run at once. Stop kills the process tree.
  - The streamed progress (assistant text, tool names, results) is stored in the app database (`delegation_events`, secrets scrubbed, each entry capped) so the Director can read it afterwards; this is a scoped exception to ADR-009 that only covers sessions the Director started from the app, and the transcript can be deleted per delegation (the audit entry stays).
  - The started session reports through the monitor plugin like any other session, so it appears in the campus; the app links it to its delegation and labels it.
- **Consequences:** Delegated sessions use the Director's Claude usage. Sessions that need a shell command cannot run it until remote approvals exist.

## Decisions made during V1.0

### ADR-034: Electron desktop app with the server as a sidecar process
- **Status:** Accepted (2026-12-01, Director decisions on V1.0 start; follows ADR-007).
- **Decision:**
  - `apps/desktop` holds an Electron main process (plain ESM JavaScript) that starts the existing server as a **separate child process** using Electron's own Node (`ELECTRON_RUN_AS_NODE`), waits for `/api/health` and shows the web client from `http://127.0.0.1:47821` in a window. If a server is already running there (for example `npm run dev`), the window uses it instead of starting a second one. The server shuts down cleanly over the IPC channel when the app quits.
  - Single instance; closing the window hides it to the system tray (Open, Start with Windows, Quit). The GPU switch `force_high_performance_gpu` asks Windows for the dedicated GPU. Renderer security: context isolation, sandbox, no Node in the page, navigation limited to the local server, other links open in the default browser. A small preload bridge exposes only the auto-start setting and the app version.
  - **Auto-start** is off by default (Director); the Settings panel turns it on or off (Windows login item, started hidden in the tray).
  - For packaging, the server and its npm dependencies are bundled into one ESM file with Vite (SSR build), so the installed app needs neither the repository nor a system Node. The web client, the monitor plugin and its installer script ship as resources.
  - **Installer:** electron-builder NSIS, per user, no administrator rights, Start menu and desktop shortcuts, uninstall from Windows Settings; unsigned (Windows SmartScreen may warn the first time).
  - **Settings panel** (also in the browser): auto-start (desktop only), monitor plugin status with install/uninstall behind a confirmation dialog (through the existing `tools/install-monitor.mjs`, which backs up `settings.json` first), data export (one JSON file) and a full purge behind a typed confirmation. Monitor changes, exports and purges are written to the audit log.
- **Consequences:** Two new development dependencies (`electron`, `electron-builder`) and their downloads (Director approved). The app data directory and database are the same as in the browser version, so both see the same data.

### ADR-035: Public release: MIT License, disclaimer, first-run tour, no personal data
- **Status:** Accepted (2026-12-01, Director).
- **Decision:**
  - Anyone may download and install the app. The project is licensed under the **MIT License** (`LICENSE`), held by "AI Studio Manager contributors" with no personal name.
  - `DISCLAIMER.md` states the following, and is not legal advice:
    - the software is provided as is and used at the user's own risk;
    - users are responsible for lawful use, including privacy and copyright law and third-party terms such as Claude Code;
    - there is no affiliation with Anthropic or other companies.
  - The NSIS installer shows the licence and disclaimer as a page that must be accepted.
  - `npm run desktop:dist` writes `legal/LICENSE-AND-DISCLAIMER.txt` and `legal/THIRD-PARTY-NOTICES.txt` (the licences of every bundled npm package) into the app. `LICENSE.electron.txt` and `LICENSES.chromium.html` come with Electron.
  - **No personal data in the repository or the app.**
    - Docs and code use generic paths and reference hardware.
    - Path buffers in the source `.blend` files were cleared: file browser directory and render output.
    - The repository is published from a new history with an anonymous author. The Director replaces the old GitHub repository.
    - The ingest token is generated per installation at first start and never committed.
  - A **guided tour** opens the first time the app is used on a computer and again from **? Tutorial** in the top bar. It has 11 steps that highlight parts of the screen. Whether it was seen is a per-viewer convenience stored in `localStorage` (`asm.tutorial`).
- **Consequences:**
  - Commits in this repository use the anonymous identity in the local git config.
  - Anyone may fork or redistribute the app under MIT, including commercially. The Director accepted this over a non-commercial licence.
  - Deleting app data does not show the tour again; clearing the app's browser storage does.

### ADR-036: The R&D Lab pavilion is removed
- **Status:** Accepted (2026-12-01, Director). Amends ADR-027 and ADR-028.
- **Decision:** The decorative R&D Lab (its island, footbridge and label) is removed from the campus. The campus shows only project studios and the reception.
- **Consequences:** One island and bridge fewer to draw; nothing else used the pavilion.

### ADR-037: End doors open only to the outside of the arm
- **Status:** Accepted (2026-12-01, Director fault report). Amends ADR-029.
- **Decision:** The courtyard side of each arm end-door cell is facade. A doorstep of two outdoor park cells outside the footprint lets walkers leave by the end door and turn into the courtyard.
- **Consequences:** No hole in the facade; the shortcut from the far rooms to the park is kept.

### ADR-038: Rooms are the project's folders; the app is not game-specific
- **Status:** Accepted (2026-12-01, Director). Supersedes the fixed game departments (ADR-021) for registered projects; amends ADR-031.
- **Decision:**
  - A registered project gets a **room layout**: up to six rooms on each arm of the horseshoe, twelve at most, each linked to one folder of the project. The layout is stored with the project (`projects.layout_json`); `null` means the classic twelve game rooms, which only demo studios keep.
  - The rooms are made from the folder names at registration (and once for projects registered earlier). Where the project has one to three top-level folders and one of them has three or more sub-folders (a game's `Assets`, a code base's `src`), the sub-folders are used. With more than twelve folders the twelve with most files win.
  - The twelve internal slot ids stay the old department ids, so agents, tasks, notes, inventory and the 2D views are keyed as before; the **label and folder** are what the user sees. A room can be renamed, moved, linked to any sub-folder (up to three levels in the picker, any folder by typing), added or removed in the room editor (drag and drop, or arrows).
  - Work is placed by the folder it touches: a room's folder claims everything below it, deeper folders first. Everything else is headquarters. In folder studios no game heuristic (file types, agent names, tool names) places work.
  - The building is generated from the room count (`studioBlueprint`): with fewer rooms it is smaller (never below two rooms per arm in height) and never larger than six per arm. The 6 + 6 blueprint is byte-identical to the former fixed one. The doorstep tiles outside the end doors are outside the footprint.
  - The scanner and the folder picker only read folder names and a capped file count; nothing is opened or written (hard rule 1).
- **Consequences:** The per-project path-rule editor is removed from the UI for registered projects (the rules API stays for classic projects). Room decoration (Blender centrepieces) follows the slot, not the folder's meaning; it is variety, not information.

### ADR-039: Sounds, courtyard showcase and automatic updates (V1.1)
- **Status:** Accepted (2026-12-01, Director).
- **Sounds:** Three short sounds synthesised with Web Audio (no audio files): *needs you* (a new blocker or a failed order), *step* (one item of a work list finished) and *done* (a list of three or more items, or an order, finished). Demo data and anything already present when the app connects never sound. On/off and volume are per-viewer settings (`localStorage`) with test buttons.
- **Courtyard showcase:** The fountain has a few slow drops (one point cloud of 14 points per studio). The model that best looks like the project's main character (by file name and folders only: hero, player, protagonist, ... with accessories, animation clips, LODs and enemies scored down; **inferred**) stands on the fountain as a slowly turning statue. Up to eight small models (2 KB to 3 MB, one folder after the other) stand on pedestals on the lawns. Models load one at a time with a triangle and mesh budget, so heavy ones are skipped. The Director can choose another model of the project, an uploaded file (stored in the app data folder, validated by its first bytes, removed by a data purge), or nothing. Models are only read from the project.
- **Automatic updates:** `electron-updater` checks the project's GitHub releases 20 seconds after start and every six hours, downloads in the background and installs when the app closes or on request. It contacts github.com only and sends nothing about the user; it can be switched off (then only "Check now" works), and it does nothing outside the installed app. The installer is unsigned, so the update is checked against the hash in `latest.yml` of the same release, not against a publisher signature. The repository address is part of the build configuration (`apps/desktop/package.json`); a fork changes it.
- **Consequences:** A release must upload the installer, its `.blockmap` and `latest.yml`. Version 1.0.0 has no updater, so its users install 1.1.0 once by hand.
