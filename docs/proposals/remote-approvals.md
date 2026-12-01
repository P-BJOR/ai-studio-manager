# Proposal: Approve Claude Code permission prompts from AI Studio Manager

Status: **PROPOSED, scheduled for V0.5** (Director decision, 2026-11-29). Requested by the Director after the A6 live test. Not implemented.

## Goal

When an agent shows "Waiting for you · Needs permission", the Director can press **Allow once** or **Deny** in AI Studio Manager instead of switching to that Claude Code session. The normal Claude Code dialog keeps working at the same time; whichever answer comes first wins.

## What the docs allow (code.claude.com/docs/en/hooks, read 2026-11-29)

- A **synchronous** `PermissionRequest` command hook may return
  `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}`
  or `{"behavior":"deny","message":"..."}`. Exit code 2 is *not* a decision on this event.
- An `async: true` hook **cannot** return a decision. The current monitor hooks therefore cannot do this; a separate synchronous hook is required.
- "The hook can't approve what a deny rule refuses": deny rules stay authoritative.
- Desktop and VS Code host Claude Code through the Agent SDK `canUseTool` callback. For such sessions the docs say: *"the hooks run alongside your host, and whichever decides first applies."* The Desktop dialog should therefore stay usable while our hook waits.
- Default command-hook timeout on `PermissionRequest` is 600 s. On timeout the output is discarded (no decision). `onFailure: "block"` would turn failures into a **deny**, so we must **not** set it.
- **Not documented** (must be measured in a spike): whether a plain terminal CLI session shows its dialog while a synchronous `PermissionRequest` hook is still running, or only after it returns.

## Design

```
Claude Code ─ PermissionRequest (sync) ─► approve.mjs ──POST /approvals (token)──► server ──WS──► Approval card in UI
                                             ▲  long-poll GET /approvals/:id/decision               │ Allow once / Deny
                                             └─────────────── decision / "answered elsewhere" ◄──────┘
```

1. **Separate, opt-in plugin `ai-studio-approvals`.** The read-only monitor stays exactly as it is, so the "monitoring never changes behaviour" guarantee still holds for anyone who installs only the monitor.
2. `approve.mjs`, all zero-dependency, does the following:
   - If the app is not running, approvals are switched off in the app, or anything fails, it exits 0 with **no output**. That is "no decision", so Claude shows its normal dialog. **It never fails open (allow) and never fails closed (deny).**
   - Otherwise it registers the request and long-polls for at most N minutes (configurable, default 10).
   - It prints the allow/deny JSON only for an explicit Director decision.
3. **"Answered elsewhere."** When the server sees `PostToolUse`, `PostToolUseFailure`, `PermissionDenied` or `Stop` for that session after the request, the pending approval resolves as *answered in Claude Code*. The hook exits silently and the card disappears.
4. **One-time decisions only.** There is no "always allow" and no `updatedPermissions` in the first version. Rule changes stay in Claude Code's own UI.
5. **What the Director sees.** To decide safely, the card must show what is being approved: tool, target path, and for Bash/PowerShell the **full command** (secrets scrubbed). This is an exception to ADR-009: request details are held **in server memory only**, never written to the database or spool, and discarded once resolved. The audit log stores decision, tool, path, time and who answered (app or Claude Code), but not the command.
6. **Security.**
   - Same token and loopback rules as `/ingest` (ADR-018).
   - The decision endpoint additionally requires a per-request random nonce delivered only over the app's WebSocket, so a local process that merely knows the session id cannot approve.
   - Every decision gets an audit entry.
7. **UI.**
   - An approval card in the Blockers panel and the agent drawer, with **Allow once** and **Deny** (and an optional deny reason).
   - A global switch "Approvals from AI Studio Manager: on/off".
   - A clear "Answered in Claude Code" state.

## Spike before building (must pass)

| # | Question | How |
|---|---|---|
| S1 | Does the Desktop dialog appear immediately while the sync hook waits? | Desktop session in Ask mode, with a hook that waits 30 s |
| S2 | Does an "allow" from the hook take effect in Desktop and close the dialog? | Same, with the hook returning allow after 5 s |
| S3 | If the Director answers in the Desktop dialog first, does Claude proceed while the hook is still waiting, and is the hook cancelled or left running? | Same, answering in Desktop |
| S4 | Terminal CLI: is the dialog delayed by the hook? | Interactive `claude` in a terminal |

If S4 shows a delay in the terminal, approvals are offered **only for sessions with `entrypoint: claude-desktop`**: the hook exits immediately for any other host.

## Cost and placement

- Roughly 1-2 days: hook + tests, server endpoints + audit table, UI card, spike.
- It conflicts with no V0.2 work; it touches the server, the web UI and a new plugin folder.
- It fits the V0.5 "command center" theme, but can be pulled forward as **V0.1.1**.

## Decision needed

Build now as V0.1.1 (spike first), or schedule for V0.5.
