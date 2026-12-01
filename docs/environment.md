# Development environment

What the project needs to build and run, and facts about Claude Code that the app relies on. Re-check versions before each milestone gate.

## Reference hardware

The performance budgets in `architecture.md` §8 target an entry-level gaming laptop: an NVIDIA GeForce GTX 1650-class GPU and 8 GB RAM.

- Server, browser or desktop app, Claude Code and a DCC tool (Unity, Blender) share the memory. Budget: server < 150 MB, web client < 400 MB.
- On laptops with two GPUs, Windows and browsers often default to the integrated one. Set the browser or the desktop app to "High performance" in Windows graphics settings. The Performance toggle under the campus shows which GPU is in use.
- Paths on Windows often contain spaces; always quote them. Console output may not be UTF-8.

## Toolchain

| Tool | Version | Notes |
|---|---|---|
| Windows | 10 or 11, x64 | The desktop app and installer are Windows-only. The server and web client also run elsewhere. |
| Node.js | 24 or later (developed on 26) | Built-in `node:sqlite`, global `fetch` and `WebSocket`; TypeScript runs through type stripping. |
| npm | 11 | npm workspaces; pnpm, yarn and bun are not needed. |
| Git | any recent | — |
| Claude Code | 2.1 or later | Needed for live monitoring and the command center, not for the demo. |
| Microsoft Edge | installed with Windows | Used by the Playwright smoke test (`npm run test:e2e`). |
| Blender | 5.x, optional | Only to edit the source `.blend` files in `assets/blender/`. The app loads the exported `.glb` files and never needs Blender at runtime. |
| Python, Rust, MSVC Build Tools | not needed | The project avoids native npm modules and Python. |

## Claude Code files (read-only facts)

- `~\.claude\settings.json`: user settings. The app only reads `enabledPlugins` to show the monitor status. It is changed only by a monitor install or uninstall that the user confirms, after a backup.
- `~\.claude.json`: account state and global config. Never read or edited by the app.
- `~\.claude\.credentials.json`: credentials. **Never read, copied or indexed.**
- `~\.claude\projects\<encoded-cwd>\<session-id>.jsonl`: full conversation transcripts. Undocumented format with complete conversation content. **Not read by the app.**
- `~\.claude\sessions\<pid>.json`: live session registry (undocumented). Fields seen: `pid`, `sessionId`, `cwd`, `startedAt`, `version`, `kind`, `entrypoint`, `name`, `status` (`busy`/`idle`), `updatedAt`. No conversation content. The app reads it to show open sessions as *inferred*.
- Claude desktop app data (`%APPDATA%\Claude`, `%LOCALAPPDATA%\Claude*`): never read or modified.

## External applications

| Application | Needed | Why |
|---|---|---|
| Blender | Only for asset work | Authoring original assets (`.blend` → `.glb`). |
| Unity | Never | The app only reads project folders and Claude Code activity. |
| Electron, electron-builder | Downloaded by `npm install` | Desktop shell and installer (ADR-034). |
