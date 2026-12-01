// AI Studio Manager desktop app (Electron main process, ADR-034).
// Starts the local server as a separate process with Electron's own Node, shows the web client in a
// window, lives in the system tray, and stops the server cleanly on quit.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { fork } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createUpdater } from './updater.mjs';

const PORT = 47821;
const BASE = `http://127.0.0.1:${PORT}`;
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
const DATA_DIR = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'AIStudioManager');
const LOG = join(DATA_DIR, 'logs', 'desktop-server.log');
const startHidden = process.argv.includes('--hidden');

// Ask Windows for the dedicated GPU (hybrid laptops default to the integrated one).
app.commandLine.appendSwitch('force_high_performance_gpu');
// The app's small sounds play without waiting for a click in the window.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  let tray = null;
  let server = null;
  let quitting = false;
  let hintShown = false;

  const paths = () =>
    app.isPackaged
      ? {
          server: join(process.resourcesPath, 'server', 'server.mjs'),
          web: join(process.resourcesPath, 'web'),
          monitor: join(process.resourcesPath, 'monitor'),
          icon: join(process.resourcesPath, 'icon.png'),
        }
      : {
          // Development: the TypeScript server straight from the repository (Node 24 strips the types).
          server: join(REPO, 'apps', 'server', 'src', 'main.ts'),
          web: join(REPO, 'apps', 'web', 'dist'),
          monitor: REPO,
          icon: join(HERE, 'resources', 'icon.png'),
        };

  function log(text) {
    try {
      mkdirSync(dirname(LOG), { recursive: true });
      if (existsSync(LOG) && statSync(LOG).size > 2 * 1024 * 1024) writeFileSync(LOG, '');
      appendFileSync(LOG, text);
    } catch {
      // logging must never break the app
    }
  }

  async function healthy(timeoutMs = 800) {
    try {
      const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Uses a server that already runs (for example `npm run dev`), otherwise starts the sidecar. */
  async function ensureServer() {
    if (await healthy()) return true;
    const p = paths();
    server = fork(p.server, [], {
      execPath: process.execPath,
      execArgv: ['--disable-warning=ExperimentalWarning'],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ASM_WEB_DIST: p.web, ASM_MONITOR_ROOT: p.monitor },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    log(`\n--- ${new Date().toISOString()} starting server (${app.isPackaged ? 'packaged' : 'development'})\n`);
    server.stdout.on('data', (b) => log(b.toString('utf8')));
    server.stderr.on('data', (b) => log(b.toString('utf8')));
    server.on('exit', (code) => {
      log(`--- server exited with code ${code}\n`);
      server = null;
      if (!quitting) dialog.showErrorBox('AI Studio Manager', `The local server stopped (code ${code}). See ${LOG}.`);
    });
    for (let i = 0; i < 60; i += 1) {
      if (await healthy()) return true;
      if (!server) return false;
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  }

  async function stopServer() {
    if (!server) return;
    const child = server;
    const exited = new Promise((r) => child.once('exit', r));
    try {
      child.send({ type: 'shutdown' });
    } catch {
      child.kill();
    }
    const timer = setTimeout(() => child.kill(), 3000);
    await exited;
    clearTimeout(timer);
  }

  function showWindow() {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 1600,
      height: 950,
      minWidth: 900,
      minHeight: 600,
      show: false,
      title: 'AI Studio Manager',
      backgroundColor: '#070a12',
      icon: paths().icon,
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(HERE, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    // Only the local app is shown in the window; any other link opens in the default browser.
    win.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith(BASE)) {
        e.preventDefault();
        if (/^https?:/.test(url)) void shell.openExternal(url);
      }
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url) && !url.startsWith(BASE)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    win.once('ready-to-show', () => {
      if (!startHidden) win.show();
    });
    win.on('close', (e) => {
      if (quitting) return;
      e.preventDefault();
      win.hide();
      if (!hintShown && tray) {
        hintShown = true;
        tray.displayBalloon?.({ title: 'AI Studio Manager', content: 'Still running in the tray. Right-click the icon to quit.' });
      }
    });
    void win.loadURL(BASE);
  }

  function autoStart() {
    return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin;
  }

  function setAutoStart(on) {
    app.setLoginItemSettings({ openAtLogin: on === true, args: ['--hidden'] });
    buildTrayMenu();
    return autoStart();
  }

  function buildTrayMenu() {
    if (!tray) return;
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open AI Studio Manager', click: showWindow },
        { type: 'separator' },
        { label: 'Start with Windows', type: 'checkbox', checked: autoStart(), click: (item) => setAutoStart(item.checked) },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() },
      ]),
    );
  }

  // Automatic updates (V1.1): status changes are pushed to the window.
  const updater = createUpdater({
    settingsFile: join(DATA_DIR, 'desktop.json'),
    onChange: (status) => win?.webContents.send('asm:update-changed', status),
  });
  ipcMain.handle('asm:update-status', () => updater.status());
  ipcMain.handle('asm:update-check', () => updater.check());
  ipcMain.handle('asm:update-download', () => updater.download());
  ipcMain.handle('asm:update-install', () => updater.install());
  ipcMain.handle('asm:set-auto-update', (_e, on) => updater.setAuto(on === true));

  ipcMain.handle('asm:info', () => ({ version: app.getVersion(), packaged: app.isPackaged }));
  ipcMain.handle('asm:get-auto-start', () => autoStart());
  ipcMain.handle('asm:set-auto-start', (_e, on) => setAutoStart(on === true));

  app.on('second-instance', showWindow);

  app.on('before-quit', (e) => {
    if (quitting) return;
    quitting = true;
    e.preventDefault();
    void stopServer().finally(() => app.quit());
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    const icon = nativeImage.createFromPath(paths().icon);
    tray = new Tray(icon.isEmpty() ? icon : icon.resize({ width: 16, height: 16 }));
    tray.setToolTip('AI Studio Manager');
    tray.on('click', showWindow);
    buildTrayMenu();
    if (!(await ensureServer())) {
      dialog.showErrorBox('AI Studio Manager', `The local server could not start on port ${PORT}. See ${LOG}.`);
      quitting = true;
      app.quit();
      return;
    }
    createWindow();
    updater.start();
  });

  // Keep running in the tray when the window is closed.
  app.on('window-all-closed', () => undefined);
}
