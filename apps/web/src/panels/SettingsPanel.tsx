import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../data/store.ts';
import { playSound } from '../audio/synth.ts';
import { formatBytes } from '../ui/AssetThumb.tsx';
import { ShowcaseSettings } from './ShowcaseSettings.tsx';
import { UpdateSettings } from './UpdateControls.tsx';

interface MonitorStatus {
  installed: boolean;
  enabled: boolean | null;
  settingsPath: string | null;
  lastBackup: string | null;
  canManage: boolean;
}
interface SettingsInfo {
  version: string;
  dataDir: string | null;
  dbBytes: number | null;
  monitor: MonitorStatus;
}

const PURGE_PHRASE = 'DELETE ALL';

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      // no JSON body
    }
    throw new Error(msg);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/**
 * Settings (V1.0, ADR-034): start with Windows (desktop app only), the monitor plugin, data export and
 * purge. Changes outside the app database ask for confirmation and are written to the audit log.
 */
export function SettingsPanel() {
  const open = useStore((s) => s.settingsOpen);
  const [info, setInfo] = useState<SettingsInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoStart, setAutoStart] = useState<boolean | null>(null);
  const [desktopVersion, setDesktopVersion] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'install' | 'uninstall' | null>(null);
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<string | null>(null);
  const [phrase, setPhrase] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const desktop = typeof window !== 'undefined' ? window.asmDesktop : undefined;
  const soundOn = useStore((st) => st.soundOn);
  const soundVolume = useStore((st) => st.soundVolume);
  const allProjects = useStore((st) => st.projects);
  const projects = useMemo(() => Object.values(allProjects).filter((pr) => !pr.isDemo), [allProjects]);

  const reload = () =>
    call<SettingsInfo>('GET', '/api/settings')
      .then(setInfo)
      .catch((e: Error) => setError(e.message));

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMessage(null);
    void reload();
    if (desktop) {
      void desktop.getAutoStart().then(setAutoStart).catch(() => setAutoStart(null));
      void desktop.info().then((i) => setDesktopVersion(i.version)).catch(() => undefined);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  const close = () => useStore.getState().openSettings(false);

  const runMonitor = async (action: 'install' | 'uninstall') => {
    setBusy(true);
    setOutput(null);
    try {
      const r = await call<{ ok: boolean; output: string }>('POST', `/api/monitor/${action}`, { confirm: true });
      setOutput(r.output);
      if (!r.ok) setError(`The ${action} did not finish; see the output.`);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const purge = async () => {
    setError(null);
    try {
      await call('POST', '/api/purge', { confirm: phrase });
      setPhrase('');
      setMessage('All app data was deleted. Project folders and Claude Code were not touched.');
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const m = info?.monitor;
  return (
    <aside className="detail settings" aria-label="Settings">
      <div className="detail-head">
        <h2>Settings</h2>
        <button className="ghost" onClick={close} aria-label="Close settings">✕</button>
      </div>
      {error && <p className="error-text">{error}</p>}
      {message && <p className="ok-text">{message}</p>}

      <h3>App</h3>
      <dl>
        <dt>Version</dt>
        <dd>{desktopVersion ? `${desktopVersion} (desktop)` : (info?.version ?? '…')}</dd>
        <dt>Data folder</dt>
        <dd className="mono">{info?.dataDir ?? '—'}</dd>
        <dt>Database</dt>
        <dd>{info?.dbBytes != null ? formatBytes(info.dbBytes) : '—'}</dd>
      </dl>
      {desktop ? (
        <label className="setting-row">
          <input
            type="checkbox"
            aria-label="Start with Windows"
            checked={autoStart === true}
            disabled={autoStart === null}
            onChange={(e) => void desktop.setAutoStart(e.target.checked).then(setAutoStart)}
          />{' '}
          Start with Windows <span className="hint">(opens hidden in the tray)</span>
        </label>
      ) : (
        <p className="hint">Start with Windows is available in the desktop app.</p>
      )}

      <h3>Updates</h3>
      <UpdateSettings />

      <h3>Sounds</h3>
      <label className="setting-row">
        <input type="checkbox" aria-label="Play sounds" checked={soundOn} onChange={(e) => useStore.getState().setSoundOn(e.target.checked)} /> Play small sounds{' '}
        <span className="hint">(something needs you, a step is done, everything is done)</span>
      </label>
      <label className="setting-row">
        Volume
        <input
          type="range"
          aria-label="Sound volume"
          min={0}
          max={1}
          step={0.05}
          value={soundVolume}
          disabled={!soundOn}
          onChange={(e) => useStore.getState().setSoundVolume(Number(e.target.value))}
          onMouseUp={() => playSound('step', soundVolume)}
        />
        <span className="hint">{Math.round(soundVolume * 100)} %</span>
      </label>
      <div className="card-actions">
        {(['attention', 'step', 'done'] as const).map((n) => (
          <button key={n} className="ghost" disabled={!soundOn} onClick={() => playSound(n, soundVolume)}>
            ▶ {n === 'attention' ? 'Needs you' : n === 'step' ? 'Step done' : 'All done'}
          </button>
        ))}
      </div>

      <h3>Rooms</h3>
      {projects.length === 0 ? (
        <p className="hint">Register a project folder to get a studio with rooms from its folders.</p>
      ) : (
        <ul className="plain">
          {projects.map((pr) => (
            <li key={pr.id}>
              {pr.name}{' '}
              <span className="hint">
                {pr.layout ? pr.layout.west.length + pr.layout.east.length : 0} rooms
              </span>{' '}
              <button className="link" onClick={() => useStore.getState().openRules(pr.id)}>
                Edit rooms…
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3>Courtyard</h3>
      {projects.length === 0 ? (
        <p className="hint">The fountain and the models of a project appear once it is registered.</p>
      ) : (
        projects.map((pr) => <ShowcaseSettings key={pr.id} project={pr} />)
      )}

      <h3>Monitor plugin</h3>
      <p>
        {m ? (m.installed ? <b className="ok-text">Installed{m.enabled === false ? ' (disabled)' : ''}</b> : <b>Not installed</b>) : '…'}{' '}
        <span className="hint">Reports Claude Code activity to this app (read-only, asynchronous hooks).</span>
      </p>
      {m?.lastBackup && <p className="hint">Last settings backup: <span className="mono">{m.lastBackup}</span></p>}
      {m && !m.canManage ? (
        <p className="hint">The installer is not available in this build. Use <span className="mono">npm run monitor:install</span>.</p>
      ) : (
        m && (
          <div className="card-actions">
            {m.installed ? (
              <button className="ghost" disabled={busy} onClick={() => setConfirm('uninstall')}>Uninstall…</button>
            ) : (
              <button disabled={busy} onClick={() => setConfirm('install')}>Install…</button>
            )}
          </div>
        )
      )}
      {output && <pre className="deleg-result">{output}</pre>}

      <h3>Data</h3>
      <p className="hint">Everything stays on this computer. Export writes one JSON file with all tables.</p>
      <div className="card-actions">
        <a className="button-link" href="/api/export" download>Export data…</a>
      </div>
      <p className="hint">
        Delete all app data: projects, history, inventory, notes, rules, sessions started from the app and the audit log. Project folders and
        Claude Code are not touched. Type <b>{PURGE_PHRASE}</b> to confirm.
      </p>
      <div className="card-actions">
        <input aria-label="Purge confirmation" value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder={PURGE_PHRASE} />
        <button className="danger-fill" disabled={phrase !== PURGE_PHRASE} onClick={() => void purge()}>Delete all data</button>
      </div>

      <h3>About</h3>
      <p className="hint">
        Free software under the MIT License, provided as is, without warranty: you use it at your own risk and are responsible for using it
        lawfully. Not affiliated with Anthropic or any other company named in the app. The licence, the disclaimer and the third-party
        licences are in the <span className="mono">legal</span> folder of the installed app and in the source repository.
      </p>

      {confirm && m && (
        <div className="modal-backdrop" role="presentation" onClick={() => !busy && setConfirm(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={`Confirm monitor ${confirm}`} onClick={(e) => e.stopPropagation()}>
            <h2>{confirm === 'install' ? 'Install the monitor plugin?' : 'Uninstall the monitor plugin?'}</h2>
            {confirm === 'install' ? (
              <ol>
                <li>Back up <span className="mono">{m.settingsPath}</span> to the app data folder.</li>
                <li>Add the local marketplace and install the plugin with the <span className="mono">claude plugin</span> command (user scope, async hooks only).</li>
                <li>Start a new Claude Code session afterwards for the hooks to take effect.</li>
              </ol>
            ) : (
              <ol>
                <li>Uninstall the plugin and remove the local marketplace with the <span className="mono">claude plugin</span> command.</li>
                <li>Restore <span className="mono">{m.settingsPath}</span> from the backup only if nothing else changed since the install.</li>
              </ol>
            )}
            <p className="hint">This changes your Claude Code settings and is written to the audit log.</p>
            <div className="card-actions">
              <button disabled={busy} onClick={() => void runMonitor(confirm)}>{busy ? 'Working…' : confirm === 'install' ? 'Install' : 'Uninstall'}</button>
              <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
