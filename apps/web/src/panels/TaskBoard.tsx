import { useState, type FormEvent } from 'react';
import type { DepartmentId, Note, Task } from '@asm/shared';
import { layoutOf, roomInfo, roomsOf } from '../ui/rooms.ts';
import { api } from '../data/api.ts';
import { useStore } from '../data/store.ts';
import { ProvenanceBadge } from '../ui/Badges.tsx';
import { relTime, useNow } from '../ui/format.ts';

type Card = { type: 'task'; at: number; task: Task } | { type: 'note'; at: number; note: Note };

/**
 * Task board (V0.4, ADR-031): tasks Claude Code reports (TaskCreated / TaskCompleted, observed) and the
 * Director's own notes (app database only), filtered by the city chosen in the list on the left.
 */
export function TaskBoard() {
  const state = useStore();
  const now = useNow(10_000);
  const city = state.city;
  const projectOfSession = (id: string) => state.sessions[id]?.projectId ?? null;
  const inCity = (projectId: string | null) =>
    city.kind === 'all' ? true : city.kind === 'unassigned' ? projectId === null : projectId === city.id;

  const cards: Card[] = [
    ...Object.values(state.tasks)
      .filter((t) => inCity(projectOfSession(t.sessionId)))
      .map((task): Card => ({ type: 'task', at: task.completedAt ?? task.createdAt, task })),
    ...Object.values(state.notes)
      .filter((n) => city.kind === 'all' || n.projectId === null || inCity(n.projectId))
      .map((note): Card => ({ type: 'note', at: note.updatedAt, note })),
  ].sort((a, b) => b.at - a.at);
  const open = cards.filter((c) => (c.type === 'task' ? c.task.status === 'open' : c.note.status === 'open'));
  const done = cards.filter((c) => !open.includes(c)).slice(0, 60);
  const scope = city.kind === 'project' ? (state.projects[city.id]?.name ?? 'Project') : city.kind === 'unassigned' ? 'Unassigned district' : 'All cities';

  return (
    <section className="panel board" aria-label="Task board">
      <div className="board-head">
        <h2>Task board · {scope}</h2>
        <span className="hint">Claude Code tasks and your notes. Notes are stored in the app database only.</span>
      </div>
      <NewNote projectId={city.kind === 'project' ? city.id : null} />
      <div className="board-columns">
        <Column title="Open" cards={open} now={now} empty="Nothing open." />
        <Column title="Done" cards={done} now={now} empty="Nothing finished yet." />
      </div>
    </section>
  );
}

function Column({ title, cards, now, empty }: { title: string; cards: Card[]; now: number; empty: string }) {
  return (
    <div className="board-column">
      <h3>
        {title} <span className="hint">{cards.length}</span>
      </h3>
      {cards.length === 0 ? <p className="hint">{empty}</p> : cards.map((c) => (c.type === 'task' ? <TaskCard key={`t:${c.task.id}`} task={c.task} now={now} /> : <NoteCard key={`n:${c.note.id}`} note={c.note} now={now} />))}
    </div>
  );
}

function TaskCard({ task, now }: { task: Task; now: number }) {
  const session = useStore((s) => s.sessions[task.sessionId]);
  const project = useStore((s) => (session?.projectId ? s.projects[session.projectId] : undefined));
  return (
    <article className={`card task ${task.status}`}>
      <div className="card-top">
        <span className="badge kind-task">TASK</span>
        <ProvenanceBadge value={task.provenance} />
        <span className="hint">{relTime(task.completedAt ?? task.createdAt, now)}</span>
      </div>
      <p className="card-text">{task.subject ?? <span className="hint">(no subject)</span>}</p>
      <p className="hint">
        {session?.name ?? `Session ${task.sessionId.slice(0, 8)}`}
        {project ? ` · ${project.name}` : ''}
      </p>
    </article>
  );
}

function NoteCard({ note, now }: { note: Note; now: number }) {
  const project = useStore((s) => (note.projectId ? s.projects[note.projectId] : undefined));
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <article className={`card note ${note.status}`}>
      <div className="card-top">
        <span className="badge kind-note">NOTE</span>
        {note.departmentId && <span className="dept-short">{roomInfo(layoutOf(note.projectId ? useStore.getState().projects[note.projectId] : null), note.departmentId).short}</span>}
        <span className="hint">{relTime(note.updatedAt, now)}</span>
      </div>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await api.updateNote(note.id, { text });
              setEditing(false);
            });
          }}
        >
          <textarea aria-label="Note text" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} />
          <div className="card-actions">
            <button type="submit" disabled={!text.trim()}>Save</button>
            <button type="button" className="ghost" onClick={() => (setEditing(false), setText(note.text))}>Cancel</button>
          </div>
        </form>
      ) : (
        <p className="card-text">{note.text}</p>
      )}
      <p className="hint">{project ? project.name : 'All projects'}</p>
      {!editing && (
        <div className="card-actions">
          {note.status === 'open' ? (
            <button onClick={() => void act(() => api.updateNote(note.id, { status: 'done' }))}>✓ Done</button>
          ) : (
            <button className="ghost" onClick={() => void act(() => api.updateNote(note.id, { status: 'open' }))}>Reopen</button>
          )}
          <button className="ghost" onClick={() => setEditing(true)}>Edit</button>
          <button
            className="ghost danger"
            onClick={() => {
              if (confirm('Delete this note? This cannot be undone.')) void act(() => api.deleteNote(note.id));
            }}
          >
            Delete
          </button>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}
    </article>
  );
}

function NewNote({ projectId }: { projectId: string | null }) {
  const projects = useStore((s) => s.projects);
  const [text, setText] = useState('');
  const [dept, setDept] = useState<DepartmentId | ''>('');
  const [target, setTarget] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const forProject = projectId ?? (target || null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createNote(text.trim(), forProject, dept || null);
      setText('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form className="new-note" onSubmit={submit}>
      <input aria-label="New note" placeholder="Write a note for the board…" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
      <select aria-label="Note department" value={dept} onChange={(e) => setDept(e.target.value as DepartmentId | '')}>
        <option value="">Any department</option>
        {roomsOf(layoutOf(forProject ? projects[forProject] : null)).map((d) => (
          <option key={d.id} value={d.id}>{d.name}</option>
        ))}
      </select>
      {projectId === null && (
        <select aria-label="Note project" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">All projects</option>
          {Object.values(projects).map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      )}
      <button type="submit" disabled={!text.trim()}>Add note</button>
      {error && <span className="error-text">{error}</span>}
    </form>
  );
}
