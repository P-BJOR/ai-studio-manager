import { useEffect, useRef, useState } from 'react';
import type { Project, Showcase, ShowcasePrefs, StatueMode } from '@asm/shared';
import { api } from '../data/api.ts';
import { useStore } from '../data/store.ts';
import { formatBytes } from '../ui/AssetThumb.tsx';

/**
 * Courtyard choices of one project (V1.1, ADR-039): what stands in the fountain (the automatic pick, a
 * model of the project, the Director's own file, or nothing) and whether small models stand on pedestals.
 */
export function ShowcaseSettings({ project }: { project: Project }) {
  const data = useStore((s) => s.showcase[project.id]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!data) void api.showcase(project.id).then((x) => useStore.getState().setShowcase(project.id, x)).catch(() => undefined);
  }, [project.id, data]);

  if (!data) return <p className="hint">{project.name}: loading…</p>;

  const apply = async (fn: () => Promise<Showcase>) => {
    setBusy(true);
    setError(null);
    try {
      useStore.getState().setShowcase(project.id, await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = (patch: Partial<ShowcasePrefs>) => apply(() => api.saveShowcase(project.id, { ...data.prefs, ...patch }));
  const mode = data.prefs.statue;
  const radio = (value: StatueMode, label: string, extra?: React.ReactNode) => (
    <label className="setting-row">
      <input
        type="radio"
        name={`statue-${project.id}`}
        aria-label={`${project.name}: ${label}`}
        checked={mode === value}
        disabled={busy}
        onChange={() => {
          if (value === 'asset') void save({ statue: 'asset', assetPath: data.prefs.assetPath ?? data.candidates[0]?.path ?? null });
          else if (value === 'custom' && !data.customExt) file.current?.click();
          else void save({ statue: value, assetPath: null });
        }}
      />{' '}
      {label} {extra}
    </label>
  );

  return (
    <div className="showcase-settings">
      <h4>{project.name}</h4>
      {radio(
        'auto',
        'Automatic',
        <span className="hint">
          {data.statueSource === 'auto' && data.statue ? `statue of ${data.statue.name} (inferred from the file name)` : 'no clear main character found, so no statue'}
        </span>,
      )}
      {radio(
        'asset',
        'A model from the project',
        data.candidates.length > 0 && (
          <select
            aria-label={`${project.name}: model for the fountain`}
            value={data.prefs.assetPath ?? ''}
            disabled={busy || mode !== 'asset'}
            onChange={(e) => void save({ statue: 'asset', assetPath: e.target.value })}
          >
            {data.candidates.map((m) => (
              <option key={m.path} value={m.path}>
                {m.path} ({formatBytes(m.size)})
              </option>
            ))}
          </select>
        ),
      )}
      {data.candidates.length === 0 && <p className="hint">No .glb, .fbx or .obj models in the inventory yet.</p>}
      {radio(
        'custom',
        'My own file',
        <>
          <button className="ghost" disabled={busy} onClick={() => file.current?.click()}>
            {data.customExt ? 'Replace file…' : 'Choose file…'}
          </button>
          {data.customExt && (
            <button className="ghost" disabled={busy} onClick={() => void apply(() => api.removeShowcaseFile(project.id))}>
              Remove file
            </button>
          )}
        </>,
      )}
      <input
        ref={file}
        type="file"
        accept=".glb,.fbx,.obj"
        aria-label={`${project.name}: your own model file`}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void apply(() => api.uploadShowcaseFile(project.id, f));
        }}
      />
      {radio('none', 'Nothing (a plain fountain)')}
      <label className="setting-row">
        <input type="checkbox" aria-label={`${project.name}: small models on pedestals`} checked={data.prefs.decor === 'auto'} disabled={busy} onChange={(e) => void save({ decor: e.target.checked ? 'auto' : 'none' })} /> Small models from
        the project on pedestals in the courtyard <span className="hint">({data.decor.length} found)</span>
      </label>
      {error && <p className="error-text">{error}</p>}
      <p className="hint">Models are only read from the project. An uploaded file is kept in the app's data folder, not in the project.</p>
    </div>
  );
}
