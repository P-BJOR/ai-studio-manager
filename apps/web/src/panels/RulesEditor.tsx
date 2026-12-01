import { useEffect, useMemo, useState } from 'react';
import { DEPARTMENTS, departmentById, type DepartmentId } from '@asm/shared';
import { api, type RuleExplanation } from '../data/api.ts';
import { useStore } from '../data/store.ts';

interface Draft {
  key: number;
  pattern: string;
  departmentId: DepartmentId;
}

let nextKey = 1;

/**
 * Per-project department rules (V0.4, ADR-031). Rules are globs on paths relative to the project
 * root, checked top to bottom before the built-in rules. Saving re-labels the inventory; activities
 * already recorded keep their department, new ones use the new rules.
 */
export function RulesEditor() {
  const projectId = useStore((s) => s.rulesProjectId);
  const project = useStore((s) => (s.rulesProjectId ? s.projects[s.rulesProjectId] : undefined));
  const saved = useStore((s) => s.rules);
  const close = () => useStore.getState().openRules(null);
  const savedRules = useMemo(
    () => Object.values(saved).filter((r) => r.projectId === projectId).sort((a, b) => a.priority - b.priority),
    [saved, projectId],
  );
  const [draft, setDraft] = useState<Draft[]>([]);
  const [testPath, setTestPath] = useState('');
  const [result, setResult] = useState<RuleExplanation | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [defaults, setDefaults] = useState<{ department: DepartmentId; globs: string[] }[]>([]);

  useEffect(() => {
    setDraft(savedRules.map((r) => ({ key: nextKey++, pattern: r.pattern, departmentId: r.departmentId })));
    setMessage(null);
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps -- reload only when another project opens

  useEffect(() => {
    if (projectId) void api.defaultRules().then(setDefaults).catch(() => setDefaults([]));
  }, [projectId]);

  const clean = draft.filter((d) => d.pattern.trim()).map((d) => ({ pattern: d.pattern.trim(), departmentId: d.departmentId }));
  const dirty = JSON.stringify(clean) !== JSON.stringify(savedRules.map((r) => ({ pattern: r.pattern, departmentId: r.departmentId })));

  // Live test of a path against the unsaved rules.
  useEffect(() => {
    if (!projectId || !testPath.trim()) {
      setResult(null);
      return;
    }
    const t = setTimeout(() => {
      api.testRule(projectId, testPath.trim(), clean).then(setResult).catch(() => setResult(null));
    }, 250);
    return () => clearTimeout(t);
  }, [projectId, testPath, JSON.stringify(clean)]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!projectId || !project) return null;

  const update = (i: number, patch: Partial<Draft>) => setDraft((d) => d.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) =>
    setDraft((d) => {
      const j = i + by;
      if (j < 0 || j >= d.length) return d;
      const out = [...d];
      [out[i], out[j]] = [out[j]!, out[i]!];
      return out;
    });

  const save = async () => {
    setMessage(null);
    try {
      await api.saveRules(projectId, clean);
      setMessage({ ok: true, text: 'Saved. The inventory has been re-labelled; new activity uses these rules.' });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  const matched = result?.source === 'project' ? Number(result.ruleId?.replace('draft-', '')) : -1;

  return (
    <aside className="detail rules-editor" aria-label="Department rules">
      <div className="detail-head">
        <h2>Department rules · {project.name}</h2>
        <button className="ghost" onClick={close} aria-label="Close rules">✕</button>
      </div>
      <p className="hint">
        Globs on paths relative to <span className="mono">{project.rootPath}</span>, checked from the top before the built-in rules.
        Example: <span className="mono">Assets/Art/Heroes/**</span> → Characters. Stored in the app database only.
      </p>

      <ol className="rule-rows">
        {draft.map((d, i) => (
          <li key={d.key} className={i === matched ? 'matched' : ''}>
            <input aria-label={`Rule ${i + 1} pattern`} className="mono" placeholder="Assets/Folder/**" value={d.pattern} onChange={(e) => update(i, { pattern: e.target.value })} />
            <select aria-label={`Rule ${i + 1} department`} value={d.departmentId} onChange={(e) => update(i, { departmentId: e.target.value as DepartmentId })}>
              {DEPARTMENTS.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </select>
            <button className="ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
            <button className="ghost" onClick={() => move(i, 1)} disabled={i === draft.length - 1} aria-label="Move down">↓</button>
            <button className="ghost danger" onClick={() => setDraft((x) => x.filter((_, k) => k !== i))} aria-label="Remove rule">✕</button>
          </li>
        ))}
      </ol>
      <div className="card-actions">
        <button className="ghost" onClick={() => setDraft((d) => [...d, { key: nextKey++, pattern: '', departmentId: 'gameplay' }])}>+ Add rule</button>
        <button onClick={() => void save()} disabled={!dirty}>Save rules</button>
        {dirty && <span className="hint">Unsaved changes</span>}
      </div>
      {message && <p className={message.ok ? 'ok-text' : 'error-text'}>{message.text}</p>}

      <h3>Test a path</h3>
      <input aria-label="Path to test" className="mono" placeholder="Assets/Art/Heroes/Knight.fbx" value={testPath} onChange={(e) => setTestPath(e.target.value)} />
      {result && (
        <p className="rule-result">
          → <b>{departmentById(result.departmentId)?.name}</b>{' '}
          <span className="hint">
            {result.source === 'project'
              ? `(your rule ${matched + 1}: ${result.pattern})`
              : result.source === 'default'
                ? `(built-in: ${result.pattern})`
                : '(no rule matched: headquarters)'}
          </span>
        </p>
      )}

      <details className="defaults">
        <summary>Built-in rules ({defaults.length})</summary>
        <ol>
          {defaults.map((r) => (
            <li key={r.department}>
              <b>{departmentById(r.department)?.name}</b>: <span className="mono hint">{r.globs.join('  ')}</span>
            </li>
          ))}
        </ol>
      </details>
    </aside>
  );
}
