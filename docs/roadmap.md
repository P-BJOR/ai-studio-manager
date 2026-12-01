# Development Roadmap

Each milestone ends at a **gate**: a demo to the Director, its acceptance criteria checked, and decision-log entries updated. The next milestone starts only after approval.

## Phase 0: Initialization (done)
- [x] Environment and Claude Code inspection (`environment.md`)
- [x] Monitoring research and Desktop compatibility (`monitoring-research.md`)
- [x] Architecture proposal (`architecture.md`), MVP (`mvp.md`), decisions (`decision-log.md`), `CLAUDE.md`
- [x] **Gate 0: Director approved the architecture (2026-11-29)**

## V0.1: Foundation and live monitoring (done)
- [x] 1. Repository scaffold: npm workspaces, strict TS, lint, Vitest, `git init`
- [x] 2. `packages/shared`: event and state schemas (Zod), department ids, provenance
- [x] 3. `packages/monitor-plugin`: `emit.mjs` + `hooks.json` + full test suite (A2, A8)
- [x] 4. `apps/server`: ingest, token, event store, spool drain, projector, registry watcher, REST, WS, demo simulator
- [x] 5. `tools/install-monitor.mjs`: built, verified in a sandbox config, and installed for real with Director approval (2026-11-29).
- [x] 6. `apps/web`: 2D Ops view (cities, departments, agents, blockers, event feed, agent detail), demo mode
- [x] 7. Live verification: headless and interactive Desktop sessions (see `v0.1-verification.md`). A6 verified live with an Ask-mode Desktop session.
- [x] **Gate 1: approved by the Director (2026-11-29)**. All acceptance criteria A1-A12 verified (see `v0.1-verification.md`).

## V0.2: Modular hexagonal 3D world (done)
- [x] 1. `packages/world-kit`: axial hex coordinates, seeded city layout, fixed department slots (ADR-021)
- [x] 2. R3F scene: instanced hex platforms, 13 primitive buildings, lighting, Bloom (toggle)
- [x] 3. Live building states, blocker beacons, agent markers, camera focus, picking → Agent/Department drawers
- [x] 4. Performance pass (instancing, shared agent beams, lazy 3D chunk, pause when hidden), perf probe, Playwright smoke test. See `v0.2-verification.md`; B5 at 1080p on the GTX 1650 still needs a Director check.
- [x] 5. **Blender**: style frame (`docs/images/style-frame-v1.png`), modular hex tile kit, first 3 department buildings (HQ, Gameplay, Warehouse) as `.glb`, loaded in the app with primitive fallback (ADR-025)
- [x] Director requests: left-drag pans, right-drag / wheel-press orbits; own base colour per city (ADR-026)
- [x] B5 verified by the Director: 140 fps on the GTX 1650 (Chrome, large demo, Blender kit)
- [x] **Gate 2 (MVP complete): approved by the Director (2026-11-29)**. All criteria B1-B6 verified (see `v0.2-verification.md`).
- **Gate 2 = MVP complete**

## V0.3: Animated agents and live activity (done, branch `v0.3-campus`)
- [x] Activity-driven sound/light wave ground (city colour, reach and speed scale with activity; pulse per tool call)
- [x] Agents as big biomechanical creatures (Blender rig, 5 animations) walking hex paths; identity colour = shade of city colour; state lamp
- [x] Subagents as small follower creatures in the parent shade (Blender rig, 3 animations), in formation
- [x] **Visual redesign: studio campus (ADR-027, Director request 2026-11-30).** Replaces the neon hex city: studio buildings with an HQ wing (Director's office / Main Chat), production hall with lounge and 12 department rooms, reception pavilion, R&D pavilion, daylight. Procedural geometry (phase 2); backup tag `backup/cyberpunk-v0.3-part1`.
- [x] Director requests (ADR-029): left drag orbits, right drag pans, wheel press centres the point under the cursor and orbits around it; end doors at the tips of both arms
- [x] Director requests (ADR-028): horseshoe studios on their own islands with water and footbridges; art wing west, tech wing east, HQ at the base; fountain park outside the main door where idle agents gather
- [x] Campus phase 3 (Blender, ADR-030): unique centrepiece per room, futuristic architecture pieces, cherry blossom trees, worker rig with art / tech / HQ-lead outfits (lead 1.25 ×)
- [x] Performance on the GTX 1650 (Director): procedural campus 144 fps without demo, 130-144 fps with the demo; with the Blender campus kit and worker rigs 138-144 fps with the demo
- [x] V0.3 verification report (`v0.3-verification.md`)
- [x] **Gate 3: approved by the Director (2026-11-30)**
- Not built at gate approval, carried over: activity timeline per agent; optional OpenTelemetry for token and cost (separate approval)

## V0.4: Project and asset management (done, merged into `main`, ADR-031)
- [x] Read-only project scanner: asset inventory by department (meshes, textures, scripts, docs), sizes, recent changes
- [x] Asset Review room (Asset Warehouse) shows the live inventory (crates by file kind, file count); thumbnails generated locally in the browser
- [x] Task board (from `TaskCreated`/`TaskCompleted`) and manual Director notes, stored in the app DB
- [x] Per-project department rule editor with a path tester
- [x] V0.4 verification report (`v0.4-verification.md`)
- [x] HQ follow-ups (Director): HQ lead redesign (open white coat, officer cap), lead keeps the Director's office, HQ lobby for general HQ work (ADR-032)
- [x] **Gate 4: approved by the Director (2026-12-01)**

## V0.5: Agent delegation and command center (done, merged into `main`, ADR-033)
- [x] Command center: the Director drafts an order, chooses project and department, and launches a Claude Code session (`claude -p --output-format stream-json`, using the existing login with no extra paid API); permission per order: Plan only (default) or Edit files; shell tools always off
- [x] Every launch is confirmed explicitly and recorded in an audit log; no silent writes to game projects
- Remote permission approvals: left out of V0.5 by the Director (2026-12-01); moved to "Later" below (ADR-019)
- [x] Live stream of delegated sessions (progress, result) stored in the app DB and deletable; stop control; delegated sessions labelled in the agent views (CMD)
- [x] Director request: the camera follows a selected agent and keeps it in the centre (ADR-029)
- [x] V0.5 verification report (`v0.5-verification.md`)
- [x] **Decision: Tauri vs Electron**: Electron (Director, 2026-12-01, ADR-007)
- [x] **Gate 5: approved by the Director (2026-12-01)**

## Later (not scheduled)
- Remote permission approvals ("Allow once" / "Deny" from the app): spike S1-S4, `ai-studio-approvals` plugin, approval endpoints, UI card (ADR-019, `docs/proposals/remote-approvals.md`)
- Activity timeline per agent; optional OpenTelemetry for token and cost (carried over from V0.3)

## V1.0: Standalone desktop application (done, Gate 6 approved 2026-12-01, ADR-034, ADR-035)
- [x] Desktop shell (Electron, ADR-007): server as a sidecar under Electron's Node; tray icon; single instance; window locked to the local app
- [x] Start with Windows, off by default (Director, 2026-12-01)
- [x] Installer: NSIS per user, no elevation, unsigned (Director, 2026-12-01)
- [x] Settings UI: monitor install/uninstall with confirmation and backup, data export, purge with a typed phrase; all audited
- [x] Docs: user guide (`user-guide.md`), privacy statement (`privacy.md`)
- [x] V1.0 verification report (`v1.0-verification.md`)
- [x] **Gate 6: approved by the Director (2026-12-01); published on GitHub**

## V1.1: Any project, sounds, courtyard, updates (built, waiting for the Director's check)
- [x] Rooms are the project's folders, up to twelve; the building shrinks with fewer rooms (ADR-038)
- [x] Room editor: overview of the horseshoe, drag and drop, link any sub-folder, add and remove rooms
- [x] Small sounds for attention, a finished step and a finished list, with volume and off switch (ADR-039)
- [x] Fountain with a few drops; statue of the main character; small project models on pedestals; choose, upload or switch off (ADR-039)
- [x] Automatic updates from GitHub releases, switchable (ADR-039)
- [x] The R&D Lab pavilion removed (ADR-036); end doors closed on the courtyard side (ADR-037)
- [x] V1.1 verification report (`v1.1-verification.md`)
- [ ] **Gate 7: the Director installs 1.1.0 and approves**
