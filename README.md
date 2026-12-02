# AI Studio Manager

A local, standalone visual manager for AI-driven project work of any kind: a game, a house design, a budget, research. Each project becomes a studio building on its own island; every main folder of the project is a room in that studio; each active Claude Code agent is a worker who walks to the room of the folder it works in, driven by real session activity. It gives whoever leads the work an overview of what happens where and when.

**Status:** V1.1. A Windows desktop app with a tray icon, built on live monitoring on a 3D studio campus, a 2D Ops view, a read-only project inventory with previews, a task board, rooms that follow the project's folders and a command center that starts confirmed Claude Code sessions. See [docs/v1.1-verification.md](docs/v1.1-verification.md) and the [user guide](docs/user-guide.md).

![The studio campus with demo data](docs/images/campus-v1.png)

## What it does

- Your Claude Code sessions as workers in a 3D studio: one studio per registered project, one room per main folder (up to twelve), headquarters in the middle, a courtyard with a fountain where idle workers gather. Works for any kind of project.
- A room editor to rename, drag, re-link and add or remove rooms.
- Live status, blockers and an event feed; a 2D view, a task board, a read-only inventory with previews, and a command center for Claude Code sessions you confirm.
- Small sounds when something needs you and when work is finished, with a volume control and an off switch.
- A statue of the project's main character in the fountain and small models on pedestals, chosen automatically or by you.
- Automatic updates from GitHub releases (switchable).

## Download (Windows 10 or 11)

1. Open the [latest release](../../releases/latest) and download `AI-Studio-Manager-Setup-1.1.0.exe`.
2. Optionally check it against `SHA256SUMS.txt` from the same release: `Get-FileHash .\AI-Studio-Manager-Setup-1.1.0.exe`.
3. Run it. The installer is not code-signed, so SmartScreen asks once: **More info → Run anyway**.
4. Accept the licence, install (current user only, no administrator rights) and start the app. A short guided tour opens the first time.

Press **Start demo** to try it without anything else installed. Live monitoring and the command center need [Claude Code](https://claude.com/claude-code), installed and signed in by you; install the monitor plugin from **⚙ Settings**. See the [user guide](docs/user-guide.md), the [privacy statement](docs/privacy.md) and the [disclaimer](DISCLAIMER.md).

## Build the desktop app from source

```powershell
npm install
npm run desktop:dist
```

This builds `apps/desktop/dist/AI-Studio-Manager-Setup-<version>.exe`, `latest.yml` and `SHA256SUMS.txt`, a per-user installer (no administrator rights, not code-signed, so SmartScreen asks once). The app keeps running in the tray, can start with Windows (off by default), and installs or removes the monitor plugin from **⚙ Settings** after a confirmation. `npm run desktop` runs the desktop shell from the source tree without installing. See [docs/user-guide.md](docs/user-guide.md).

## Quick start (development)

Requires Node.js 24 or later (developed on 26). No Python, Rust or native build tools are needed.

```powershell
npm install
npm run dev
```

Open http://127.0.0.1:5173. Without the monitor plugin you will already see open Claude Code sessions from the session registry (marked **INF**, inferred). Press **Start demo** to see simulated activity (marked **DEMO**).

### Live monitoring (optional, changes your Claude Code settings)

```powershell
npm run monitor:status
npm run monitor:install -- --yes
```

This backs up `%USERPROFILE%\.claude\settings.json` and installs the `ai-studio-monitor` plugin through the official `claude plugin` CLI. Start a new Claude Code session afterwards. Remove it again with `npm run monitor:uninstall -- --yes`, which restores the original settings bytes when nothing else changed.

The plugin's hooks run asynchronously, always exit 0, and send only metadata to `127.0.0.1`. That metadata is event names, tool names, file paths and timestamps. Prompts, responses, tool output and full shell commands are never sent. When the app is closed, events wait in a local spool file.

## How it works

```
Claude Code (Desktop / CLI) ─ async hooks ─► emit.mjs ─► 127.0.0.1:47821/ingest ─► SQLite (event log → state)
                                                         └─(app closed)─► spool.jsonl ─┘
~/.claude/sessions registry (read-only, inferred) ─────────────────────────────────┘
Server ─ WebSocket ─► web client (3D studio campus, Ops 2D, Board, Command)
```

Runtime data lives in `%LOCALAPPDATA%\AIStudioManager\`. Registered projects are only read, never written.

## Documents

| Document | Contents |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Master instructions for Claude Code |
| [docs/architecture.md](docs/architecture.md) | Architecture, data model, folder structure |
| [docs/monitoring-research.md](docs/monitoring-research.md) | How Claude Code sessions are monitored |
| [docs/environment.md](docs/environment.md) | Reference hardware and toolchain |
| [docs/mvp.md](docs/mvp.md) | MVP and acceptance criteria |
| [docs/user-guide.md](docs/user-guide.md) | Installing and using the desktop app |
| [docs/privacy.md](docs/privacy.md) | What is collected, what is not, and how to export or delete it |
| [docs/v0.1-verification.md](docs/v0.1-verification.md) ... [v1.0](docs/v1.0-verification.md) | Verification reports per milestone |
| [docs/roadmap.md](docs/roadmap.md) | Milestones V0.1 → V1.0 |
| [docs/decision-log.md](docs/decision-log.md) | Decision log (ADRs) |

## Licence and disclaimer

Free software under the [MIT License](LICENSE). Provided as is, without warranty: you use it at your own risk and are responsible for using it in line with the laws and third-party terms that apply to you. See [DISCLAIMER.md](DISCLAIMER.md). Not affiliated with Anthropic or any other company named here. All assets are original work; third-party software licences ship with the installed app.

## Rooms
Headquarters in the middle, up to six rooms on each arm. The rooms are the project's own folders. Demo studios show twelve classic game rooms.

## Publishing a release (maintainers)

1. Raise the version in `package.json`, `apps/web/package.json`, `apps/desktop/package.json` and `apps/server/src/version.ts`.
2. `npm run desktop:dist` builds `apps/desktop/dist`.
3. Create a GitHub release with the tag `v<version>` and upload **three** files: `AI-Studio-Manager-Setup-<version>.exe`, its `.exe.blockmap` and `latest.yml` (the installed apps find updates through it), plus `SHA256SUMS.txt`.
4. A fork changes `build.publish` (owner and repository) in `apps/desktop/package.json`, or its apps will look for updates in this repository.
