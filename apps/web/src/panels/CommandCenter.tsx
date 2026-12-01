import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  isDelegationActive,
  type AuditEntry,
  type Delegation,
  type DelegationEvent,
  type DelegationMode,
  type DepartmentId,
  type Project,
} from '@asm/shared';
import { api } from '../data/api.ts';
import { useStore } from '../data/store.ts';
import { relTime, useNow } from '../ui/format.ts';
import { layoutOf, roomInfo, roomsOf } from '../ui/rooms.ts';

const MODE_TEXT: Record<DelegationMode, { title: string; detail: string }> = {
  plan: { title: 'Plan only', detail: 'Reads and plans. Never changes files.' },
  edit: { title: 'Edit files', detail: 'May change files in the project folder without asking.' },
};

interface Draft {
  projectId: string;
  departmentId: DepartmentId | null;
  mode: DelegationMode;
  order: string;
}

/**
 * Command center (V0.5, ADR-033): the Director writes an order, confirms it, and the app starts a
 * Claude Code session in the project folder. Shell commands are always off; every start, stop and
 * deletion is written to the audit log.
 */
export function CommandCenter() {
  const projects = useStore((s) => s.projects);
  const delegations = useStore((s) => s.delegations);
  const selectedId = useStore((s) => s.selectedDelegationId);
  const now = useNow(5000);
  const list = Object.values(delegations).sort((a, b) => b.createdAt - a.createdAt);
  const current = (selectedId && delegations[selectedId]) || list[0];
  const realProjects = Object.values(projects).filter((p) => !p.isDemo).sort((a, b) => a.name.localeCompare(b.name));
  const [pending, setPending] = useState<Draft | null>(null);

  return (
    <section className="panel command" aria-label="Command center">
      <div className="board-head">
        <h2>Command center</h2>
        <span className="hint">Start a Claude Code session in a project with your existing login. Shell commands are always off.</span>
      </div>
      <div className="command-grid">
        <div className="command-left">
          <OrderForm projects={realProjects} onReview={setPending} />
          <h3>Sessions</h3>
          {list.length === 0 ? (
            <p className="hint">No sessions started from the app yet.</p>
          ) : (
            <ul className="deleg-list">
              {list.map((d) => (
                <li key={d.id}>
                  <button className={`deleg-row ${current?.id === d.id ? 'selected' : ''}`} onClick={() => useStore.getState().openDelegation(d.id)}>
                    <StatusBadge status={d.status} />
                    <span className="deleg-order">{d.order}</span>
                    <span className="hint">
                      {projects[d.projectId]?.name ?? 'Removed project'} · {relTime(d.createdAt, now)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <AuditLog />
        </div>
        <div className="command-right">{current ? <DelegationView d={current} now={now} /> : <p className="hint">Write an order to start.</p>}</div>
      </div>
      {pending && <ConfirmStart draft={pending} project={projects[pending.projectId]} onClose={() => setPending(null)} />}
    </section>
  );
}

function OrderForm({ projects, onReview }: { projects: Project[]; onReview(d: Draft): void }) {
  const city = useStore((s) => s.city);
  const [projectId, setProjectId] = useState('');
  const [departmentId, setDepartmentId] = useState<DepartmentId | ''>('');
  const [mode, setMode] = useState<DelegationMode>('plan');
  const [order, setOrder] = useState('');
  const chosen = projectId || (city.kind === 'project' && projects.some((p) => p.id === city.id) ? city.id : (projects[0]?.id ?? ''));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!chosen || !order.trim()) return;
    onReview({ projectId: chosen, departmentId: departmentId || null, mode, order: order.trim() });
  };

  if (projects.length === 0) {
    return <p className="hint">Register a project folder in the list on the left first. Demo projects have no folder to work in.</p>;
  }
  return (
    <form className="order-form" onSubmit={submit}>
      <div className="order-row">
        <select aria-label="Order project" value={chosen} onChange={(e) => setProjectId(e.target.value)}>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select aria-label="Order department" value={departmentId} onChange={(e) => setDepartmentId(e.target.value as DepartmentId | '')}>
          <option value="">Any department</option>
          {roomsOf(layoutOf(projects.find((p) => p.id === chosen))).map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>
      <textarea aria-label="Order" placeholder="What should the session do?" rows={4} maxLength={8000} value={order} onChange={(e) => setOrder(e.target.value)} />
      <fieldset className="mode-pick">
        <legend className="hint">Permission</legend>
        {(['plan', 'edit'] as const).map((m) => (
          <label key={m}>
            <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} /> <b>{MODE_TEXT[m].title}</b>{' '}
            <span className="hint">{MODE_TEXT[m].detail}</span>
          </label>
        ))}
      </fieldset>
      <button type="submit" disabled={!chosen || !order.trim()}>Review and start…</button>
    </form>
  );
}

/** The Director's explicit, per-action authorization (CLAUDE.md hard rule 1). */
function ConfirmStart({ draft, project, onClose }: { draft: Draft; project: Project | undefined; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await api.startDelegation(draft);
      useStore.getState().openDelegation(d.id);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Confirm session start" onClick={(e) => e.stopPropagation()}>
        <h2>Start a Claude Code session?</h2>
        <dl>
          <dt>Project</dt>
          <dd>{project?.name}</dd>
          <dt>Folder</dt>
          <dd className="mono">{project?.rootPath}</dd>
          <dt>Department</dt>
          <dd>{draft.departmentId ? roomInfo(layoutOf(project), draft.departmentId).name : 'Any'}</dd>
          <dt>Permission</dt>
          <dd className={draft.mode === 'edit' ? 'warn-text' : ''}>
            <b>{MODE_TEXT[draft.mode].title}</b>: {MODE_TEXT[draft.mode].detail} Shell commands are off.
          </dd>
        </dl>
        <p className="order-preview">{draft.order}</p>
        <p className="hint">The session uses your Claude Code login and usage. The start is written to the audit log.</p>
        {error && <p className="error-text">{error}</p>}
        <div className="card-actions">
          <button onClick={() => void start()} disabled={busy} className={draft.mode === 'edit' ? 'danger-fill' : ''}>
            {busy ? 'Starting…' : 'Start session'}
          </button>
          <button className="ghost" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function DelegationView({ d, now }: { d: Delegation; now: number }) {
  const project = useStore((s) => s.projects[d.projectId]);
  const events = useStore((s) => s.delegationEvents[d.id]);
  const agentId = useStore((s) => (d.sessionId && s.agents[d.sessionId] ? d.sessionId : null));
  const [error, setError] = useState<string | null>(null);
  const stream = useRef<HTMLOListElement>(null);
  const active = isDelegationActive(d.status);

  // Load the stored progress once; live steps arrive as deltas.
  useEffect(() => {
    let alive = true;
    api
      .delegationDetail(d.id)
      .then((r) => alive && useStore.setState((s) => ({ delegationEvents: { ...s.delegationEvents, [d.id]: mergeEvents(r.events, s.delegationEvents[d.id]) } })))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [d.id]);

  useEffect(() => {
    if (active && stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [events?.length, active]);

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="deleg-view">
      <div className="deleg-head">
        <StatusBadge status={d.status} />
        <span>
          <b>{project?.name ?? 'Removed project'}</b>
          {d.departmentId && <span className="hint"> · {roomInfo(layoutOf(project), d.departmentId).name}</span>}
          <span className="hint"> · {MODE_TEXT[d.mode].title}</span>
        </span>
        <span className="hint">
          started {relTime(d.startedAt, now)}
          {d.endedAt ? ` · ended ${relTime(d.endedAt, now)}` : ''}
          {d.turns ? ` · ${d.turns} turns` : ''}
        </span>
      </div>
      <p className="order-preview">{d.order}</p>
      <div className="card-actions">
        {active && <button className="danger-fill" onClick={() => void act(() => api.stopDelegation(d.id))}>Stop session</button>}
        {agentId && (
          <button className="ghost" onClick={() => (useStore.getState().setView('city'), useStore.getState().selectAgent(agentId))}>
            Show agent
          </button>
        )}
        {!active && (
          <button
            className="ghost danger"
            onClick={() => {
              if (confirm('Delete this session and its stored progress? The audit log keeps the record. This cannot be undone.')) void act(() => api.deleteDelegation(d.id));
            }}
          >
            Delete transcript
          </button>
        )}
      </div>
      {d.error && <p className="error-text">{d.error}</p>}
      {error && <p className="error-text">{error}</p>}
      <h3>Progress</h3>
      {!events || events.length === 0 ? (
        <p className="hint">{active ? 'Waiting for the session…' : 'No progress stored.'}</p>
      ) : (
        <ol className="deleg-stream" ref={stream}>
          {events.map((e) => (
            <EventRow key={e.id} e={e} />
          ))}
        </ol>
      )}
      {d.resultText && (
        <>
          <h3>Result</h3>
          <pre className="deleg-result">{d.resultText}</pre>
        </>
      )}
    </div>
  );
}

function EventRow({ e }: { e: DelegationEvent }) {
  const label = e.kind === 'tool' ? (e.tool ?? 'tool') : e.kind === 'tool_result' ? '↳' : e.kind;
  return (
    <li className={`ev ev-${e.kind}`}>
      <span className="ev-kind">{label}</span>
      <span className="ev-text">{e.text || '—'}</span>
    </li>
  );
}

function StatusBadge({ status }: { status: Delegation['status'] }) {
  return <span className={`badge deleg-status st-${status}`}>{status}</span>;
}

function AuditLog() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const count = useStore((s) => Object.keys(s.delegations).length);
  useEffect(() => {
    if (open) void api.audit().then(setEntries).catch(() => setEntries([]));
  }, [open, count]);
  return (
    <details className="audit" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Audit log</summary>
      {!entries ? (
        <p className="hint">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="hint">Nothing recorded yet.</p>
      ) : (
        <ol>
          {entries.map((a) => (
            <li key={a.id}>
              <span className="mono">{new Date(a.at).toLocaleString()}</span> <b>{a.action}</b> <span className="hint">{summary(a)}</span>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

function summary(a: AuditEntry): string {
  try {
    const d = JSON.parse(a.detail) as { mode?: string; folder?: string; order?: string };
    return [d.mode, d.folder, d.order ? `"${d.order.slice(0, 80)}"` : null].filter(Boolean).join(' · ');
  } catch {
    return '';
  }
}

function mergeEvents(stored: DelegationEvent[], live: DelegationEvent[] | undefined): DelegationEvent[] {
  if (!live || live.length === 0) return stored;
  const seen = new Set(stored.map((e) => e.id));
  return [...stored, ...live.filter((e) => !seen.has(e.id))].sort((a, b) => a.seq - b.seq);
}
