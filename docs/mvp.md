# Minimum Viable Product and Acceptance Criteria

Status: **PROPOSED** (2026-11-29)

## MVP definition

**MVP = V0.1 (live monitoring) + a basic V0.2 (3D hex city with placeholder geometry).**

The MVP is the smallest build where the Director can run normal Claude Code sessions and see, without opening Claude Code, which projects are active, which agents work in which department, and who is waiting for them. Everything shown must be real data, or labelled otherwise.

### In scope
- Monitor plugin (async hooks), sanitizing emitter, spool fallback
- Server: ingest, event store, projector, registry watcher, REST and WS
- Project registration (manual), automatic session → project mapping
- Default department rules
- 2D Ops view: projects, sessions, agents, current activity, blockers, event feed
- 3D city: one city per project, 13 hex-platform buildings made from primitives, agent markers moving between buildings, blocker beacons, click to inspect
- Provenance badges everywhere; demo mode
- Guided install and uninstall of the monitor, with a settings backup

### Out of scope for the MVP
Blender assets, animated characters, asset management, task delegation, OpenTelemetry, desktop packaging, transcript reading.

## Acceptance criteria

### V0.1: Foundation and live monitoring

| ID | Criterion | Verification |
|---|---|---|
| A1 | With the monitor installed and the app **closed**, Claude Code Desktop sessions behave normally. No added prompts, no context injection, no visible delay. | Manual session plus a check of the transcript: the hook leaves no output in context. |
| A2 | The emitter always exits 0 and prints nothing to stdout, including with invalid stdin, the server down, or a disk-full spool. | Unit tests (`emit.test.mjs`). |
| A3 | A fresh Desktop session in a registered project appears in the Ops view within 2 s of `SessionStart`. | Manual plus a timestamp check. |
| A4 | Tool activity (tool name, target path, department) updates within 1 s of `PreToolUse`. | Manual plus an integration test that POSTs fixture events. |
| A5 | Two or more simultaneous sessions (different projects, plus a subagent) are shown as separate agents, with correct parent/child links. | Manual, 2 Desktop sessions plus one Agent tool call. |
| A6 | Permission prompts appear as a blocker within 2 s and clear when resolved. | Manual. |
| A7 | Events emitted while the app is closed show up after restart (spool drain). Nothing is duplicated. | Integration test. |
| A8 | No prompt text, assistant text, tool output, full shell commands or secrets are stored. | Test: grep the DB and spool for canary strings placed in prompts and tool inputs. |
| A9 | Every agent, activity and blocker shows a provenance badge (observed / inferred / demo). Demo data never mixes with real projects. | UI review plus an API schema test. |
| A10 | The installer backs up `~\.claude\settings.json`, changes only plugin entries, and uninstall restores the original byte-for-byte (apart from what Claude Code itself changed in between). | Scripted diff. |
| A11 | Server binds to 127.0.0.1 only. Ingest without a valid token is rejected. | Test. |
| A12 | No files in monitored game projects are created or modified. | Test: snapshot the mtimes of a fixture project before and after. |

### V0.2 (MVP part): 3D hex world

| ID | Criterion |
|---|---|
| B1 | Each registered project renders as a city on a hex platform, with all 13 department buildings at stable, seeded positions. |
| B2 | Building state (idle / active / blocked) follows live data within 1 s. Glow color is never the only signal; there is an icon or label too. |
| B3 | Agents appear as markers at their current department and move when the department changes. |
| B4 | Clicking a building or agent opens the same detail panel as the 2D Ops view. |
| B5 | 60 fps at 1080p on the GTX 1650 with 3 cities and 20 agents (demo load). Rendering pauses when the window is hidden. |
| B6 | Camera: orbit, pan, zoom, and "focus city" / "focus agent". |
