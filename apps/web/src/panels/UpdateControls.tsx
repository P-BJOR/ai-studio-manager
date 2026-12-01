import { useEffect, useState } from 'react';

/** Update status of the desktop app (V1.1); null in a browser, where there is nothing to update. */
export function useUpdateStatus(): AsmUpdateStatus | null {
  const bridge = typeof window !== 'undefined' ? window.asmDesktop : undefined;
  const [status, setStatus] = useState<AsmUpdateStatus | null>(null);
  useEffect(() => {
    if (!bridge?.updateStatus) return undefined;
    let alive = true;
    void bridge.updateStatus().then((s) => alive && setStatus(s)).catch(() => undefined);
    const off = bridge.onUpdate((s) => alive && setStatus(s));
    return () => {
      alive = false;
      off();
    };
  }, [bridge]);
  return status;
}

/** A small pill in the top bar when an update has been downloaded and waits for a restart. */
export function UpdateBadge() {
  const status = useUpdateStatus();
  const bridge = window.asmDesktop;
  if (!bridge || !status || (status.state !== 'ready' && status.state !== 'downloading')) return null;
  if (status.state === 'downloading') return <span className="pill muted" title="Downloading the update in the background">Update {status.version} · {status.percent ?? 0} %</span>;
  return (
    <button className="pill update-ready" title="Close the app, install the update and start the new version" onClick={() => void bridge.installUpdate()}>
      ⬆ Update {status.version} ready · Restart
    </button>
  );
}

const STATE_TEXT: Record<AsmUpdateStatus['state'], string> = {
  disabled: 'Updates work in the installed app.',
  idle: 'No check yet.',
  checking: 'Checking…',
  none: 'You have the latest version.',
  available: 'A new version is available.',
  downloading: 'Downloading…',
  ready: 'Ready to install.',
  error: 'Could not check for updates.',
};

/** Settings section: automatic updates on or off, check now, install. Desktop app only. */
export function UpdateSettings() {
  const status = useUpdateStatus();
  const bridge = window.asmDesktop;
  if (!bridge || !status) return <p className="hint">Updates are handled by the installed desktop app.</p>;
  const when = status.lastChecked ? new Date(status.lastChecked).toLocaleString() : null;
  return (
    <>
      <label className="setting-row">
        <input type="checkbox" aria-label="Update automatically" checked={status.autoUpdate} disabled={status.state === 'disabled'} onChange={(e) => void bridge.setAutoUpdate(e.target.checked)} /> Update automatically{' '}
        <span className="hint">(checks github.com every few hours; installs when you close the app)</span>
      </label>
      <p>
        Version {status.current}. {STATE_TEXT[status.state]}
        {status.version && status.state !== 'none' && <b> {status.version}</b>}
        {status.state === 'downloading' && status.percent !== null && ` ${status.percent} %`}
        {status.error && <span className="error-text"> {status.error}</span>}
        {when && <span className="hint"> Last checked {when}.</span>}
      </p>
      <div className="card-actions">
        <button className="ghost" disabled={['disabled', 'checking', 'downloading', 'ready'].includes(status.state)} onClick={() => void bridge.checkForUpdate()}>
          Check now
        </button>
        {status.state === 'available' && <button onClick={() => void bridge.downloadUpdate()}>Download {status.version}</button>}
        {status.state === 'ready' && <button onClick={() => void bridge.installUpdate()}>Restart and install {status.version}</button>}
      </div>
    </>
  );
}
