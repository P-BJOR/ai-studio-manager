# User guide: AI Studio Manager 1.0

AI Studio Manager shows your Claude Code work as a studio campus. Each registered project is a horseshoe-shaped studio on its own island. Rooms are the project's folders, and Claude Code sessions are workers in those rooms. Everything runs on this computer.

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

## Rooms are your folders

The app works for any kind of project: a game, a house design, a budget, research. When you register a project folder, every main folder becomes a room on one of the two arms of the studio, named after the folder. Headquarters is in the middle; the courtyard with the fountain is between the arms. Work that touches a folder happens in its room; anything else happens in headquarters. A project with few folders gets a smaller building; the building never has more than twelve rooms (six per arm).

Change the rooms under **Rooms** next to the project, or **⚙ Settings → Rooms → Edit rooms…**: the overview shows both arms. Drag a room to another place or the other arm (or use the arrows), rename it, link it to any other folder of the project (type a path such as `Assets/Art`, or pick from the list), add a room or remove one, then **Save rooms**. **Make from folders** starts over from the project's main folders. The app only reads folder names; your project is never changed.

## Register a project

Type the project folder in **Register project** in the left panel. The app scans the folder read-only for an inventory and never writes to it.

## Sounds

Three short sounds, kept small on purpose: a soft two-note chime when something needs you (a new blocker, a failed order), a small *pling* each time one item of a work list is finished, and a brighter run when a whole list of three or more items, or a command-center order, is finished. Demo data never makes sound. Under **⚙ Settings → Sounds** you can switch sounds off, set the volume and listen to each one. Sounds follow the work lists Claude Code reports through the monitor plugin.

## The courtyard

The fountain has a few slow drops. If the project has a model that clearly looks like its main character (a file called *Hero*, *Player*, *Protagonist* and similar, in .glb, .fbx or .obj), it stands on the fountain as a statue. Small models from the project stand on round pedestals on the lawns. Under **⚙ Settings → Courtyard** you can keep the automatic choice, pick any model of the project, upload your own file (kept in the app's data folder, not in the project), choose nothing, or switch the pedestal models off. Models that are too heavy are skipped so the campus stays smooth.

## Updates

In the installed app, **⚙ Settings → Updates** shows the version. The app looks for a newer release on GitHub a little after start and every few hours, downloads it in the background and installs it when you close the app; a green **Update ready · Restart** button in the top bar installs it right away. Switch automatic updates off there, and **Check now** still works. Version 1.0.0 cannot update itself: install 1.1.0 once by hand.

## Monitor plugin

The plugin reports Claude Code activity to the app. Install or remove it from **⚙ Settings → Monitor plugin**. A dialog lists what will happen before anything changes:

- **Install:** backs up `%USERPROFILE%\.claude\settings.json` to the app data folder, then adds the local marketplace and the plugin through the official `claude plugin` command. Start a new Claude Code session afterwards.
- **Uninstall:** removes the plugin and the marketplace, and restores the backed-up settings only if nothing else has changed since.

Both actions are written to the audit log. From a source checkout you can do the same with `npm run monitor:install -- --yes` and `npm run monitor:uninstall -- --yes`.

## Data

All app data lives in `%LOCALAPPDATA%\AIStudioManager\`:

| Path | Contents |
|---|---|
| `asm.db` | SQLite database: events, projects (with their rooms), sessions, inventory, tasks, notes, courtyard choices, command-center sessions, audit log |
| `showcase\` | Model files you uploaded for the fountain |
| `desktop.json` | Desktop settings: automatic updates on or off |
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
