# User guide: AI Studio Manager 1.0

AI Studio Manager shows your Claude Code work as a studio campus. Each registered game project is a horseshoe-shaped studio on its own island. Departments are rooms, and Claude Code sessions are workers in those rooms. Everything runs on this computer.

## Install

1. Download `AI-Studio-Manager-Setup-1.0.0.exe` from the project's GitHub releases (or build it with `npm run desktop:dist`; it lands in `apps/desktop/dist/`) and run it.
2. The installer is **not code-signed**, so Windows SmartScreen may say "Windows protected your PC". Choose **More info → Run anyway**.
3. Read and accept the licence and disclaimer: the software is free (MIT License), provided as is, and used at your own risk.
4. The app installs for your user only. It needs no administrator rights, and you can choose the folder. It creates a desktop shortcut and a Start menu shortcut.
5. Start **AI Studio Manager** from the shortcut. The guided tour opens the first time.

Uninstall it from **Settings → Apps → Installed apps**. Your data folder is kept; see [Data](#data). If you installed the monitor plugin from the desktop app, uninstall the plugin first (Settings panel) so Claude Code does not keep pointing at the removed app folder.

## Guided tour

The first time you open the app on a computer, a short tour of 11 steps shows the main parts of the screen. Use **Next** and **Back** (or the arrow keys); **Skip tour** or Esc closes it. Open it again at any time with **? Tutorial** in the top bar.

## Window and tray

- Closing the window keeps the app running in the system tray, so monitoring continues. The first time, a notification says so.
- Click the tray icon to open the window again. Right-click it for **Open**, **Start with Windows** and **Quit**.
- **Quit** stops the local server as well. Claude Code is not affected. While the app is closed, the monitor plugin keeps its events in a local spool file, and they appear the next time you start the app.
- Only one copy runs at a time; starting it again brings up the existing window.
- If a development server (`npm run dev`) is already running on port 47821, the desktop app uses it instead of starting its own.

## Start with Windows

Off by default. Turn it on in **Settings** or in the tray menu. The app then starts hidden in the tray when you sign in to Windows.

## The campus

| Action | Mouse |
|---|---|
| Orbit | Left drag |
| Pan | Right drag |
| Orbit around a point (and centre it) | Press the wheel and drag |
| Zoom | Wheel |
| Inspect a room or worker; the camera follows a selected worker | Click |

Labels show where facts come from: **OBS** (observed from a hook event), **INF** (inferred from the session registry or a rule), **DEMO** (simulated, only after **Start demo**). **CMD** marks sessions started from the command center.

Other views in the top bar: **Ops 2D**, **Board** (tasks), **Command** (start a confirmed Claude Code session in a registered project, Plan only by default).

## Register a project

Type the project folder in **Register project** in the left panel. The app scans the folder read-only for an inventory (models, textures, audio and scripts) and never writes to it. **Rules** on a project lets you change which paths and tools map to which department.

## Monitor plugin

The plugin reports Claude Code activity to the app. Install or remove it from **⚙ Settings → Monitor plugin**. A dialog lists what will happen before anything changes:

- **Install:** backs up `%USERPROFILE%\.claude\settings.json` to the app data folder, then adds the local marketplace and the plugin through the official `claude plugin` command. Start a new Claude Code session afterwards.
- **Uninstall:** removes the plugin and the marketplace, and restores the backed-up settings only if nothing else has changed since.

Both actions are written to the audit log. From a source checkout you can do the same with `npm run monitor:install -- --yes` and `npm run monitor:uninstall -- --yes`.

## Data

All app data lives in `%LOCALAPPDATA%\AIStudioManager\`:

| Path | Contents |
|---|---|
| `asm.db` | SQLite database: events, projects, sessions, inventory, tasks, rules, notes, command-center sessions, audit log |
| `spool.jsonl` | Events the plugin saved while the app was closed |
| `backups\` | Copies of your Claude Code `settings.json` made before plugin changes |
| `logs\desktop-server.log` | Output of the server started by the desktop app |

In **⚙ Settings → Data**:

- **Export data…** downloads one JSON file with all tables.
- **Delete all data** empties every table after you type `DELETE ALL`. Project folders, Claude Code and the settings backups are not touched.

See [privacy.md](privacy.md) for what is collected and what is not.

## Licence

MIT License, provided as is; see `LICENSE` and `DISCLAIMER.md` in the repository, or the `resources\legal` folder of the installed app, which also holds the licences of the third-party software.

## Troubleshooting

| Symptom | What to do |
|---|---|
| "The local server could not start on port 47821" | Another program uses the port. Close it, or stop `npm run dev`, and start the app again. The log is in `logs\desktop-server.log`. |
| No workers appear | Check **Settings → Monitor plugin**. Sessions without the plugin show only as inferred (INF) from the session registry. |
| Low frame rate | Turn on **Performance** under the campus to see fps and draw calls. On laptops with two GPUs, Windows should pick the dedicated one; check **Settings → System → Display → Graphics** if it does not. |
