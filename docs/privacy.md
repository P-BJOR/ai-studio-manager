# Privacy statement: AI Studio Manager

AI Studio Manager is a local tool. It has no account, no telemetry, no analytics and no cloud service. Nothing it collects leaves this computer.

## What is collected

The monitor plugin (`ai-studio-monitor`) runs as asynchronous Claude Code hooks. It sends one small JSON event per hook to `http://127.0.0.1:47821` and nowhere else. An event contains only metadata:

- the hook event name (for example `PreToolUse`, `SessionStart`), a timestamp and the Claude Code process id;
- the session id, subagent id and type, the working folder and the permission mode;
- the session title, the model name, task subjects and the *length* of a prompt (never its text); titles and subjects are capped at 160 characters, and anything that looks like a secret is scrubbed from them;
- the tool name, the MCP server name, and for file tools the file path;
- for shell tools only the first command word, and only when it is on a fixed allow-list (for example `npm`, `git`); never the arguments.

The privacy filter in `packages/monitor-plugin/scripts/emit.mjs` drops every other field by default. The server validates each event against a strict schema and rejects anything else.

**Never collected:** prompts, Claude's responses, tool input and output, file contents, full shell commands, transcripts (`~\.claude\projects\*.jsonl`), credentials, `.env` files, tokens or keys.

## What else the app reads

- `~\.claude\sessions\` (the Claude Code session registry), read-only, to show open sessions as *inferred*.
- `~\.claude\settings.json`, only to see whether the plugin is enabled, and to back it up before an install or uninstall that you confirm.
- Registered project folders, read-only: folder names (to make the rooms), and for the inventory file names, sizes and dates. Model files are read only to show them in the courtyard (the statue and pedestal models) and for previews. Media previews are served only for inventoried files inside the project. Caches and files with credential-like names are skipped.

## What the app writes

- Its own data folder, `%LOCALAPPDATA%\AIStudioManager\` (database, spool file, backups, logs, models you upload for the fountain, desktop settings).
- Your Claude Code settings, only when you confirm a plugin install or uninstall in the app or run `npm run monitor:install|uninstall -- --yes`. Each change is backed up and recorded in the audit log.
- With **Start with Windows** on, one Windows sign-in entry for the app.
- Game projects: never by the app itself. A command-center session that you start in **Edit files** mode is a Claude Code session; Claude Code edits the project under its own permission rules, and the launch is recorded in the audit log.

## Network

The one outside connection is the **update check** of the desktop app: it asks github.com for the newest release of this project and downloads it. GitHub sees the usual network details of any download (your IP address and the app version in the request); the app sends nothing else, and nothing about your projects or sessions. Switch it off under ⚙ Settings → Updates. Nothing else leaves the computer.

The server listens on `127.0.0.1` only and refuses browser requests from other origins. The desktop window only shows the local app; other links open in your default browser. The command center uses your existing Claude Code login; the app itself calls no external API.

## Your control

- **Export:** ⚙ Settings → Data → Export data… writes all tables to one JSON file.
- **Delete:** ⚙ Settings → Data → Delete all data (type `DELETE ALL`). You can also delete the whole `%LOCALAPPDATA%\AIStudioManager\` folder while the app is closed.
- **Stop monitoring:** uninstall the plugin in ⚙ Settings, or with `claude plugin uninstall ai-studio-monitor@ai-studio-manager`.
