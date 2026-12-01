# Monitoring Claude Code Sessions: Research

Date: 2026-11-29. Sources: official docs at code.claude.com (hooks, monitoring-usage, settings, statusline) and read-only inspection of `~\.claude` on this machine.

## Candidate data sources

| # | Source | Officially supported | Latency | Content risk | Covers Desktop sessions | Verdict |
|---|---|---|---|---|---|---|
| 1 | **Hooks** (command type, `async: true`) | Yes, documented and stable | Real time, per tool call | We control what leaves the hook | Yes. Docs: hook events fire "wherever it runs", including the Desktop app | **Primary source** |
| 2 | **Session registry** `~\.claude\sessions\<pid>.json` | No, internal and undocumented | Polled (2 s) | Low (metadata only) | Yes (`entrypoint: claude-desktop`) | **Secondary, read-only.** Liveness, busy/idle, session name. Flagged as *inferred*. |
| 3 | **OpenTelemetry** (metrics + events via OTLP) | Yes | 5 s (logs), 60 s (metrics) | Prompts redacted by default; contains `user.email` | Yes (`service.name=claude-code-desktop`) | **Optional, opt-in, V0.3+.** Accurate tokens and cost. Requires `env` in user settings. |
| 4 | **Transcripts** `projects\*.jsonl` | No, internal format | Near real time | **High**: full conversation, tool output, possibly secrets | Yes | **Not used by default.** Possibly later as an opt-in, metadata-only backfill. |
| 5 | **Status line** command | Yes | Per assistant message | Low | Not documented for Desktop | **Not used.** There is only one status line per user, so it would take over the user's status line. |
| 6 | HTTP hooks (`type: http`) | Yes | Real time | Controlled | Yes | **Rejected.** No `async` flag, so a slow or stopped collector adds latency to every tool call. |

## Hook design that cannot interfere with Claude Code

Rules taken from the hooks documentation:

- `async: true` command hooks run in the background and cannot block or alter results.
- Exit code 0 with **no stdout**. On `UserPromptSubmit`, `SessionStart` and `PostModelSwitch`, stdout is injected into Claude's context. On `PreCompact` it becomes compaction instructions.
- Never exit 2. Never emit `decision` / `permissionDecision` JSON. Never set `onFailure: "block"`.
- On Windows, use the exec form (`command` + `args`) so the hook does not depend on a shell.
- Hooks for one event run in parallel, so our hook never delays the user's other hooks.
- Hook entries from plugins merge with user and project hooks; they never replace them.
- `disableAllHooks: true` or disabling the plugin turns monitoring off instantly.

The emitter script (`packages/monitor-plugin/scripts/emit.mjs`) therefore:

1. Reads stdin (max 1 MB, then truncates).
2. Removes content fields from the payload (see Privacy below).
3. POSTs to `http://127.0.0.1:<port>/ingest` with a 300 ms timeout.
4. If the post fails, appends one line to a local spool file. The server drains the spool on start, so no events are lost while the app is closed.
5. Exits 0 under every condition (top-level try/catch, plus a hard 2 s self-kill timer).

## Events subscribed

| Event | Used for |
|---|---|
| `SessionStart` / `SessionEnd` | Agent appears / leaves the city. `source`, `reason`, `model`. |
| `UserPromptSubmit` | Director gave an order. Prompt length only, never text. |
| `PreToolUse` / `PostToolUse` / `PostToolUseFailure` | Current activity, department classification (tool + file path), duration, failures. |
| `PermissionRequest`, `Notification` (`permission_prompt`, `idle_prompt`) | **Blockers**: the agent is waiting for the Director. |
| `SubagentStart` / `SubagentStop` | Subagents become child characters (`agent_id`, `agent_type`). |
| `Stop` / `StopFailure` | Turn finished / failed. |
| `TaskCreated` / `TaskCompleted` | Task board. Subject only. |
| `PreCompact` / `PostCompact`, `CwdChanged` | Status detail and project re-mapping. |

## Privacy filter (default)

| Field | Kept | Dropped |
|---|---|---|
| `session_id`, `agent_id`, `agent_type`, `hook_event_name`, `cwd`, `permission_mode`, `model`, timestamps | ✓ | |
| `tool_name`, `tool_use_id`, `duration_ms`, success/failure flag | ✓ | |
| `tool_input.file_path` / `path` / `pattern` (file tools) | ✓ path only | |
| Bash/PowerShell `command` | Only the first word (`git`, `npm`), and only if it is on an allow-list | Full command line |
| `prompt`, `last_assistant_message`, `tool_response`, `tool_input.content`, `old_string`, `new_string`, URLs, query strings | | ✓ (lengths only) |
| `transcript_path` | | ✓ |
| Anything matching secret patterns (keys, tokens, `password=`) | | ✓ |

## Desktop compatibility

- Desktop Code tab sessions read the same `~\.claude\settings.json` and plugins as the CLI (settings docs).
- Hook events fire in Desktop sessions (hooks docs).
- This machine's live sessions are all `entrypoint: claude-desktop`, and they show in the registry.
- Running sessions may need a restart or `/reload-plugins` before a newly installed plugin takes effect. V0.1 acceptance verifies this with a fresh Desktop session.
- Cloud sessions do not read `~\.claude\settings.json`, so they are out of scope.
- The Desktop app's own data (`%APPDATA%\Claude`) is never touched.

## Open questions: answers from V0.1

1. **`${CLAUDE_PLUGIN_ROOT}` on Windows.** We used the `command` string form (`node "${CLAUDE_PLUGIN_ROOT}/scripts/emit.mjs"`). It expands and runs correctly in real sessions (verified 2026-11-29 with `--plugin-dir`).
2. **Cost.** Median 84 ms per hook process (bare Node: 45 ms). Async, so Claude Code does not wait. No visible effect on headless runs.
3. **Registry stability.** Still undocumented. The watcher tolerates missing files, corrupt JSON and missing fields, and reports "unavailable" instead of failing (tested).
4. **Ordering.** Confirmed out of order in practice (e.g. a subagent's `PreToolUse` logged after the parent's `Stop`). The projector ignores state changes from events older than the agent's latest state, and matches Pre/Post by `tool_use_id` in either order (tested).
5. **New finding: exit hooks can be lost.** In headless `-p` runs, async `Stop`/`SessionEnd` hooks may be killed when the process exits. Covered by ADR-017 (registry and stale-timer fallback).
