import { useState, type FormEvent } from 'react';
import { api } from '../data/api.ts';
import { cityStats } from '../data/selectors.ts';
import { useStore, type CityFilter } from '../data/store.ts';
import { orderedCityKeys } from '../world/model.ts';

function same(a: CityFilter, b: CityFilter): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== 'project' || (b.kind === 'project' && a.id === b.id);
}

export function CityList() {
  const state = useStore();
  const projects = Object.values(state.projects).sort((a, b) => Number(a.isDemo) - Number(b.isDemo) || a.name.localeCompare(b.name));
  const unassignedCwds = [
    ...new Set(
      Object.values(state.sessions)
        .filter((s) => s.projectId === null && s.endedAt === null && s.cwd && s.provenance !== 'demo')
        .map((s) => s.cwd as string),
    ),
  ];

  // Rendered via a plain function call, not as a nested component type: a component defined inside
  // render is a new type every time, which remounts every row on each update and swallows clicks.
  const colors = new Map(orderedCityKeys(state).map((k) => [k.key, k.color]));
  const row = (key: string, filter: CityFilter, label: string, sub?: string) => {
    const stats = cityStats(state, filter);
    const color = colors.get(key);
    const inv = filter.kind === 'project' ? state.inventories[filter.id] : undefined;
    return (
      <li key={key} className="city-item">
        <button className={`city-row ${same(state.city, filter) ? 'selected' : ''}`} onClick={() => state.setCity(filter)}>
          <span className="city-name">
            {color && <span className="city-swatch" style={{ background: color }} aria-hidden="true" />}
            {label}
          </span>
          {sub && <span className="city-sub">{sub}</span>}
          <span className="city-stats">
            <span title="Active agents">{stats.active}/{stats.online}</span>
            {stats.blockers > 0 && <span className="blocker-count" title="Open blockers">⚑ {stats.blockers}</span>}
          </span>
          {inv && (
            <span className="city-inventory" title="Files in the project inventory">
              {inv.scanning ? 'scanning…' : `${inv.files.toLocaleString()} files`}
            </span>
          )}
        </button>
        {filter.kind === 'project' && (
          <button className="row-action ghost" onClick={() => state.openRules(filter.id)} title="Rooms of this studio: folders, names and layout">
            Rooms
          </button>
        )}
      </li>
    );
  };

  return (
    <section className="panel cities">
      <h2>Cities</h2>
      <ul className="city-list">
        {row('all', { kind: 'all' }, 'All activity')}
        {projects.map((p) => row(p.id, { kind: 'project', id: p.id }, p.name, p.isDemo ? 'demo data' : p.rootPath))}
        {row('unassigned', { kind: 'unassigned' }, 'Unassigned district', 'sessions outside registered projects')}
      </ul>
      <RegisterProject suggestions={unassignedCwds} />
    </section>
  );
}

function RegisterProject({ suggestions }: { suggestions: string[] }) {
  const [rootPath, setRootPath] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    try {
      const p = await api.registerProject(rootPath.trim(), name.trim() || undefined);
      setMessage({ ok: true, text: `Registered "${p.name}"` });
      setRootPath('');
      setName('');
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    }
  };

  return (
    <form className="register" onSubmit={submit}>
      <h3>Register project</h3>
      <p className="hint">Stored in the app database only. The project folder is never modified.</p>
      <input
        aria-label="Project root folder"
        placeholder="C:\Games\MyGame"
        value={rootPath}
        onChange={(e) => setRootPath(e.target.value)}
        list="cwd-suggestions"
      />
      <datalist id="cwd-suggestions">
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <input aria-label="City name" placeholder="City name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
      <button type="submit" disabled={!rootPath.trim()}>Register</button>
      {suggestions.length > 0 && (
        <div className="suggestions">
          <span className="hint">Active unassigned folders:</span>
          {suggestions.map((s) => (
            <button type="button" key={s} className="link" onClick={() => setRootPath(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {message && <p className={message.ok ? 'ok-text' : 'error-text'}>{message.text}</p>}
    </form>
  );
}
