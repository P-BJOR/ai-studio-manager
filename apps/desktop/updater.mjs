// Automatic updates (V1.1, ADR-039). Checks the project's GitHub releases for a newer version, downloads it in
// the background and installs it when the app is closed (or on request). Contacts github.com only, sends
// nothing about the user, and can be switched off; then only the "Check now" button does anything.
import { app } from 'electron';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 20 * 1000;

/** A short, plain reason for a failed check (the technical text can be long). */
function friendly(err) {
  const text = String(err?.message ?? err);
  if (/latest\.yml/.test(text) && /404/.test(text)) return 'The newest release has no update file yet.';
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_INTERNET|ERR_NAME|net::|getaddrinfo/i.test(text)) return 'No connection to github.com.';
  if (/403|429|rate limit/i.test(text)) return 'GitHub did not answer right now; it will be tried again later.';
  return text.split('\n')[0].slice(0, 120);
}

/** States: disabled (not an installed app), idle, checking, none, available, downloading, ready, error. */
export function createUpdater({ settingsFile, onChange }) {
  let settings = { autoUpdate: true };
  try {
    if (existsSync(settingsFile)) settings = { ...settings, ...JSON.parse(readFileSync(settingsFile, 'utf8')) };
  } catch {
    // unreadable settings: keep the defaults
  }
  const saveSettings = () => {
    try {
      mkdirSync(dirname(settingsFile), { recursive: true });
      writeFileSync(settingsFile, JSON.stringify(settings));
    } catch {
      // not being able to save must not break updates
    }
  };

  let status = {
    state: app.isPackaged ? 'idle' : 'disabled',
    autoUpdate: settings.autoUpdate,
    version: null,
    percent: null,
    error: null,
    lastChecked: null,
    current: app.getVersion(),
  };
  const set = (patch) => {
    status = { ...status, ...patch, autoUpdate: settings.autoUpdate };
    onChange(status);
  };

  let updater = null;
  if (app.isPackaged) {
    try {
      updater = createRequire(import.meta.url)('electron-updater').autoUpdater;
      updater.autoDownload = settings.autoUpdate;
      updater.autoInstallOnAppQuit = settings.autoUpdate;
      updater.allowPrerelease = false;
      updater.allowDowngrade = false;
      updater.logger = null;
      updater.on('checking-for-update', () => set({ state: 'checking', error: null }));
      updater.on('update-not-available', () => set({ state: 'none', lastChecked: Date.now(), version: null }));
      updater.on('update-available', (info) => set({ state: settings.autoUpdate ? 'downloading' : 'available', version: info.version, percent: 0, lastChecked: Date.now() }));
      updater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.round(p.percent) }));
      updater.on('update-downloaded', (info) => set({ state: 'ready', version: info.version, percent: 100 }));
      updater.on('error', (err) => set({ state: 'error', error: friendly(err), lastChecked: Date.now() }));
    } catch (err) {
      updater = null;
      status = { ...status, state: 'disabled', error: `updates unavailable: ${err.message}` };
    }
  }

  const check = async () => {
    if (!updater || ['checking', 'downloading', 'ready'].includes(status.state)) return status;
    try {
      await updater.checkForUpdates();
    } catch {
      // reported through the error event
    }
    return status;
  };

  let timers = [];
  const start = () => {
    if (!updater) return;
    timers.push(setTimeout(() => settings.autoUpdate && void check(), FIRST_CHECK_MS));
    timers.push(setInterval(() => settings.autoUpdate && void check(), CHECK_EVERY_MS));
  };

  return {
    start,
    stop: () => timers.forEach((t) => clearTimeout(t) || clearInterval(t)),
    status: () => status,
    check,
    setAuto(on) {
      settings.autoUpdate = on === true;
      saveSettings();
      if (updater) {
        updater.autoDownload = settings.autoUpdate;
        updater.autoInstallOnAppQuit = settings.autoUpdate;
      }
      set({});
      return status;
    },
    /** Downloads an update that was found while automatic updates are off. */
    async download() {
      if (updater && status.state === 'available') {
        set({ state: 'downloading', percent: 0 });
        try {
          await updater.downloadUpdate();
        } catch {
          // reported through the error event
        }
      }
      return status;
    },
    /** Closes the app and installs the downloaded update, then starts the new version. */
    install() {
      if (updater && status.state === 'ready') updater.quitAndInstall(true, true);
    },
  };
}
