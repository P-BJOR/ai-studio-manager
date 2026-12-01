# CLAUDE.md: AI Studio Manager

## Roles
- **The user is the Game Director.** They set direction, approve architecture, approve milestone gates, and authorize any action outside this repository.
- **Claude is the executing developer.** Claude implements, tests, documents and reports honestly, including failures and unverified items.

## Product
A standalone, local visual manager for AI-driven project work of any kind (games, design, finance, research). Projects are horseshoe-shaped studio buildings on their own islands of a modern AI game-studio campus, departments are rooms in each studio, and Claude Code agents are office workers who gather at the fountain park when idle (ADR-027, ADR-028; code and data still say "city" for a project). It is a functional tool first: real data and reliability come before graphics. Read `docs/architecture.md` before any structural change.

## Current phase
**V1.0 (Electron desktop app, ADR-034) was approved at Gate 6 on 2026-12-01 and published on GitHub.** V1.1 (rooms from the project's folders, sounds, courtyard showcase, automatic updates; ADR-038, ADR-039) is built and waits for the Director's check (`docs/v1.1-verification.md`). Build the installer with `npm run desktop:dist`. V0.5 was approved on 2026-12-01 (`docs/v0.5-verification.md`). V0.4 was approved on 2026-12-01 (`docs/v0.4-verification.md`). Remote approvals were left out of V0.5 (ADR-019); the V1.0 shell is Electron (ADR-007). V0.3 was approved on 2026-11-30 (`docs/v0.3-verification.md`). Gates 0, 1 and 2 (MVP complete) were approved on 2026-11-29; see `docs/v0.1-verification.md` and `docs/v0.2-verification.md`. On 2026-11-30 the Director approved the studio-campus redesign (ADR-027): phases 0-3 (backup tag, campus layout, procedural campus, Blender campus kit and worker rig in `assets/blender/asm_campus_v1.blend`, ADR-030) are done. The monitor plugin is installed in the Director's Claude Code. Work one milestone at a time and stop at each gate. Remote permission approvals are scheduled for V0.5 (ADR-019).

The Director may chat in another language; everything written to the repository stays in English.

## Commands
| Command | Purpose |
|---|---|
| `npm run dev` | Server (watch, port 47821) + Vite client (http://127.0.0.1:5173) |
| `npm start` | Build the web client, serve everything from the server on http://127.0.0.1:47821 |
| `npm test` | Vitest: plugin, server, world-kit, web model and reducers |
| `npm run test:e2e` | Build + Playwright smoke test in the installed Edge (isolated server on port 47901) |
| `npm run lint` | TypeScript strict typecheck for all packages |
| `npm run validate:plugin` | `claude plugin validate` for the plugin and the marketplace |
| `npm run desktop` | Build the web client and run the Electron shell from the source tree |
| `npm run desktop:dist` | Build the NSIS installer into `apps/desktop/dist/` (unsigned, per user) |
| `npm run monitor:status` | Show whether the monitor plugin is installed |
| `npm run monitor:install -- --yes` / `monitor:uninstall -- --yes` | **Only with Director approval.** Changes `~\.claude\settings.json` through the `claude plugin` CLI, with a backup. |

Test the plugin without installing: `claude -p "..." --plugin-dir packages/monitor-plugin` (run it in a scratch folder, never in a game project). After editing an installed plugin: `claude plugin update ai-studio-monitor@ai-studio-manager`.

## Hard rules
1. **Never modify monitored game projects** (any folder registered as a project, and any other game or Unity project on the machine) without explicit, per-action authorization from the Director. The app reads them; it does not write to them.
2. **Preserve Claude Code settings and integrations.** Never edit `~\.claude\settings.json`, `~\.claude.json`, plugins, MCP config, or Desktop app data (`%APPDATA%\Claude`) without explicit approval. Back up first, change the minimum, and provide an uninstall path.
3. **Never read credentials.** `~\.claude\.credentials.json`, `.env` files, tokens and keys are off-limits. Transcripts (`~\.claude\projects\*.jsonl`) are not read by the app.
4. **Monitoring must not interfere.** Hooks are `async: true` command hooks that always exit 0, never write stdout, never return decisions, never use `onFailure: "block"`.
5. **Keep data local.** Bind to `127.0.0.1` only. No telemetry, no cloud services, no additional paid APIs.
6. **Label truth.** Every displayed fact carries provenance: `observed` (direct event), `inferred` (heuristic or registry), `demo` (seeded). Never present demo or inferred data as observed.
7. **Independence.** No dependency on Unity, Blender at runtime, or any specific kind of project. The rooms of a studio come from the project's own folders (room layout in the app DB, ADR-038); only demo studios use the classic game rooms.
8. **External applications.** Blender, Unity or other installers are never required silently. Tell the Director when one must be opened or installed, and why, before relying on it.

## Tech stack (accepted, see `docs/decision-log.md`)
Node 26 running TypeScript directly via type stripping, Fastify 5, built-in `node:sqlite` (server) · React 19 + TypeScript 7 + Vite 8 + Zustand 5 + React Three Fiber 9 + drei 10 + postprocessing (web) · `@asm/world-kit` (pure TS studio blueprint, floor grid and campus layout) · Zod 4 schemas in `@asm/shared/schema`, browser-safe types in `@asm/shared` · Vitest 5 · npm workspaces · Claude Code plugin with async hooks (monitoring) · Blender → `.glb` (assets) · Electron 45 desktop shell with an NSIS installer from electron-builder (ADR-007, ADR-034).

Server code must stay erasable TypeScript (no enums, namespaces or parameter properties) and import with `.ts` extensions. The plugin emitter (`packages/monitor-plugin/scripts/*.mjs`) must stay zero-dependency plain JS, because it is copied into Claude's plugin cache.

Avoid native npm modules (no MSVC Build Tools on this machine). Do not use Python. Use npm, not pnpm, yarn or bun.

## Conventions
- English for code, comments, docs, file names, commit messages.
- TypeScript `strict`. ESM everywhere. No `any` without a comment.
- File names: `kebab-case.ts`; React components `PascalCase.tsx`.
- Shared types come from `packages/shared` only. Never redefine event shapes elsewhere.
- Every new event field passes the privacy filter in `packages/monitor-plugin/scripts/emit.mjs` **and** server-side Zod validation; content fields default to dropped.
- 3D code: the scene is a pure function of `buildWorld(state)` (`apps/web/src/world/model.ts`); no business logic in components; animation in `useFrame` via refs; respect the performance budgets in `docs/architecture.md` §8 (GTX 1650-class GPU, 8 GB RAM; check with the Performance toggle).
- Do not use drei `<Html>` (empty labels under React 19, ADR-020); add world labels through `LabelLayer` in `world/labels.tsx`.
- Never define a React component inside another component's render; it remounts on every update.
- Assets: original work only. Record each asset in `assets/ASSET_MANIFEST.md` (source file, author tool, licence). Follow its conventions: `<asset>_body` / `<asset>_neon` nodes (`_neon` = accent and status trim, recoloured at runtime), base-centre origins, 1 unit = one floor cell, collection export from scene **Kit**. Do not bake status or studio colours into assets.
- Blender via MCP: work only in `assets/blender/*.blend`; save before risky operations; never select objects across scenes or view layers (crashed Blender 5.3); tell the Director before Blender must be opened.
- Windows paths contain spaces; always quote. Prefer Node scripts over shell scripts for tooling.
- **No personal data in the repository or the app (ADR-035).** No user, machine or folder names, e-mail addresses, real project names or keys in code, docs, tests or assets; use generic examples (`C:GamesMyGame`). Renders and screenshots must carry no metadata (Blender stamps are off; strip PNG text/EXIF chunks). Before a .blend is committed, check that it holds no absolute user paths. Commits use the anonymous identity in the local git config.

## Workflow
- Start of each task: check `docs/roadmap.md` for the active milestone and `docs/decision-log.md` for constraints.
- Any architectural change: add or supersede an ADR in `docs/decision-log.md` in the same change.
- Before calling something done: run `npm test` and `npm run lint` (once they exist) and verify the behaviour live where possible. Report what was **not** verified.
- Update `docs/roadmap.md` checkboxes as items complete.
- Commit only when the Director asks.

## Key documents
- `docs/architecture.md`: system design, data model, folder structure, budgets
- `docs/monitoring-research.md`: Claude Code monitoring sources, hook rules, privacy filter
- `docs/environment.md`: reference hardware, toolchain and Claude Code file facts
- `docs/mvp.md`: MVP scope and acceptance criteria (A1-A12, B1-B6)
- `docs/v0.1-verification.md` ... `docs/v0.5-verification.md`: what was verified, how, and what is still open
- `docs/roadmap.md`: milestones and gates
- `docs/decision-log.md`: decisions (ADRs)
