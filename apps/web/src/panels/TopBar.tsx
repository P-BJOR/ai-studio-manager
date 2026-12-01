import { useState } from 'react';
import { api } from '../data/api.ts';
import { useStore } from '../data/store.ts';
import { relTime, useNow } from '../ui/format.ts';
import { UpdateBadge } from './UpdateControls.tsx';

export function TopBar() {
  const connection = useStore((s) => s.connection);
  const health = useStore((s) => s.health);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hookAge = health?.lastHookEventAt ? now - health.lastHookEventAt : null;
  const monitorState = !health?.lastHookEventAt ? 'none' : hookAge !== null && hookAge < 15 * 60_000 ? 'live' : 'quiet';

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">⬡</span>
        <span className="brand-name">AI STUDIO MANAGER</span>
        <span className="brand-version">v{health?.version ?? '1.1.0'}</span>
      </div>

      <nav className="view-tabs" aria-label="View">
        <button className={view === 'city' ? 'active' : ''} aria-pressed={view === 'city'} onClick={() => setView('city')}>
          City 3D
        </button>
        <button className={view === 'ops' ? 'active' : ''} aria-pressed={view === 'ops'} onClick={() => setView('ops')}>
          Ops 2D
        </button>
        <button className={view === 'board' ? 'active' : ''} aria-pressed={view === 'board'} onClick={() => setView('board')}>
          Board
        </button>
        <button className={view === 'command' ? 'active' : ''} aria-pressed={view === 'command'} onClick={() => setView('command')}>
          Command
        </button>
      </nav>

      <div className="status-strip">
        <span className={`pill conn-${connection}`} title="WebSocket connection to the local server">
          {connection === 'open' ? 'Server connected' : connection === 'connecting' ? 'Connecting…' : 'Server offline'}
        </span>
        <span className={`pill monitor-${monitorState}`} title="Time since the last real hook event">
          Hooks: {monitorState === 'none' ? 'no events yet' : `last ${relTime(health?.lastHookEventAt, now)}`}
        </span>
        <span className={`pill ${health?.registry.available ? 'registry-on' : 'registry-off'}`} title="Undocumented Claude Code session registry (inferred data)">
          Registry: {health?.registry.available ? `${health.registry.liveSessions} live` : 'unavailable'}
        </span>
        <span className="pill muted">{health?.eventsTotal ?? 0} events</span>
        <UpdateBadge />
      </div>

      <div className="demo-controls">
        {health?.demoRunning ? (
          <button disabled={busy} onClick={() => run(api.demoStop)}>Stop demo</button>
        ) : (
          <>
            <button disabled={busy} onClick={() => run(() => api.demoStart('small'))}>Start demo</button>
            <button disabled={busy} onClick={() => run(() => api.demoStart('large'))} title="Three demo cities with about 20 agents (performance test load)">
              Large demo
            </button>
          </>
        )}
        <button disabled={busy} className="ghost" onClick={() => run(api.demoClear)} title="Delete all demo data">
          Clear demo
        </button>
        <button className="ghost tutorial-button" onClick={() => useStore.getState().openTutorial(true)} title="Open the guided tour of the app again">
          ? Tutorial
        </button>
        <button className="ghost settings-button" onClick={() => useStore.getState().openSettings(!useStore.getState().settingsOpen)} title="Settings: start with Windows, monitor plugin, data export and purge">
          ⚙ Settings
        </button>
        {error && <span className="error-text">{error}</span>}
      </div>
    </header>
  );
}
