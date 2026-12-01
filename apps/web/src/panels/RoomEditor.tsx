import { useEffect, useMemo, useState } from 'react';
import { MAX_ROOMS, MAX_ROOMS_PER_ARM, type RoomLayout } from '@asm/shared';
import { api } from '../data/api.ts';
import { useStore } from '../data/store.ts';
import { addRoom, cloneLayout, flipRoom, moveRoom, nudgeRoom, removeRoom, roomCount, sameLayout, unlinkedFolders, updateRoom, type RoomRef, type Side } from './roomEdit.ts';

/**
 * Room layout of a studio (ADR-038): an overview of the horseshoe where every room shows one folder
 * of the project. Rooms are made from the folder names; here they can be renamed, dragged to another
 * place or arm, linked to any sub-folder, added (up to twelve) or removed. The building shrinks with
 * fewer rooms and never grows past twelve.
 */
export function RoomEditor() {
  const projectId = useStore((s) => s.rulesProjectId);
  const project = useStore((s) => (s.rulesProjectId ? s.projects[s.rulesProjectId] : undefined));
  const close = () => useStore.getState().openRules(null);
  const saved = project?.layout ?? null;
  const [draft, setDraft] = useState<RoomLayout | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragFrom, setDragFrom] = useState<RoomRef | null>(null);

  // Load the saved layout when another project opens, or when the saved one changes and nothing is being edited.
  useEffect(() => {
    setDraft(saved ? cloneLayout(saved) : null);
    setMessage(null);
  }, [projectId, JSON.stringify(saved)]); // eslint-disable-line react-hooks/exhaustive-deps -- reload on a new project or a saved change
  useEffect(() => {
    setFolders([]);
    if (projectId && saved) void api.projectFolders(projectId).then(setFolders).catch(() => setFolders([]));
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps -- one folder list per opened project

  const dirty = useMemo(() => !sameLayout(draft, saved), [draft, saved]);
  if (!projectId || !project) return null;

  const run = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      setMessage({ ok: true, text: okText });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  if (!saved || !draft) {
    return (
      <aside className="detail room-editor" aria-label="Rooms">
        <div className="detail-head">
          <h2>Rooms · {project.name}</h2>
          <button className="ghost" onClick={close} aria-label="Close rooms">✕</button>
        </div>
        <p className="hint">Demo studios keep the classic rooms. Register a real project folder to get rooms from its folders.</p>
      </aside>
    );
  }

  const total = roomCount(draft);
  const edit = (next: RoomLayout) => setDraft(next);
  const dropOn = (to: RoomRef) => {
    if (dragFrom) edit(moveRoom(draft, dragFrom, to));
    setDragFrom(null);
  };

  const column = (side: Side) => (
    <div
      className={`room-col ${dragFrom ? 'dropping' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        dropOn({ side, index: draft[side].length });
      }}
      aria-label={side === 'west' ? 'West arm' : 'East arm'}
    >
      <h4>{side === 'west' ? 'West arm' : 'East arm'} <span className="hint">{draft[side].length}/{MAX_ROOMS_PER_ARM}</span></h4>
      <ol>
        {draft[side].map((r, index) => {
          const at: RoomRef = { side, index };
          const linked = !r.folder || folders.includes(r.folder);
          return (
            <li
              key={r.id}
              className={`room-tile ${dragFrom?.side === side && dragFrom.index === index ? 'dragging' : ''}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', `${side}:${index}`);
                e.dataTransfer.effectAllowed = 'move';
                setDragFrom(at);
              }}
              onDragEnd={() => setDragFrom(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                dropOn(at);
              }}
            >
              <div className="room-tile-head">
                <span className="grip" aria-hidden="true" title="Drag to move">⠿</span>
                <input aria-label={`Name of room ${index + 1} on the ${side} arm`} value={r.label} maxLength={40} onChange={(e) => edit(updateRoom(draft, at, { label: e.target.value }))} />
                <button className="ghost" aria-label={`Move ${r.label} up`} disabled={index === 0} onClick={() => edit(nudgeRoom(draft, at, -1))}>↑</button>
                <button className="ghost" aria-label={`Move ${r.label} down`} disabled={index === draft[side].length - 1} onClick={() => edit(nudgeRoom(draft, at, 1))}>↓</button>
                <button className="ghost" aria-label={`Move ${r.label} to the other arm`} onClick={() => edit(flipRoom(draft, at))}>⇄</button>
                <button className="ghost" aria-label={`Remove ${r.label}`} onClick={() => edit(removeRoom(draft, at))}>✕</button>
              </div>
              <input
                className="mono"
                aria-label={`Folder of ${r.label}`}
                list="room-folders"
                placeholder="Folder in the project (empty: none)"
                value={r.folder ?? ''}
                onChange={(e) => edit(updateRoom(draft, at, { folder: e.target.value.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || null }))}
              />
              {!linked && <span className="hint">Not in the first three levels of the project; it is checked on save.</span>}
            </li>
          );
        })}
      </ol>
      <button
        className="ghost room-add"
        disabled={draft[side].length >= MAX_ROOMS_PER_ARM || total >= MAX_ROOMS}
        onClick={() => {
          const suggestion = unlinkedFolders(draft, folders.filter((f) => !f.includes('/')))[0];
          edit(addRoom(draft, side, suggestion ?? 'New room', suggestion ?? null));
        }}
      >
        + Add room
      </button>
    </div>
  );

  return (
    <aside className="detail room-editor" aria-label="Rooms">
      <div className="detail-head">
        <h2>Rooms · {project.name}</h2>
        <button className="ghost" onClick={close} aria-label="Close rooms">✕</button>
      </div>
      <p className="hint">
        Every room shows one folder of the project; work in that folder happens in that room. The building has {total} of at most {MAX_ROOMS} rooms and
        gets smaller with fewer. Drag a room to move it, or use the arrows.
      </p>
      <datalist id="room-folders">
        {folders.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>

      <div className="room-map" aria-label="Overview of the studio">
        <div className="room-hq">Headquarters · Director's office, meeting rooms, planning</div>
        <div className="room-arms">
          {column('west')}
          <div className="room-courtyard" aria-hidden="true">
            <span>⛲</span>
            <small>courtyard</small>
          </div>
          {column('east')}
        </div>
      </div>

      <div className="card-actions">
        <button
          disabled={busy || !dirty}
          onClick={() => void run(() => api.saveLayout(projectId, draft), 'Saved. The studio and the inventory now follow these rooms.')}
        >
          Save rooms
        </button>
        <button className="ghost" disabled={busy || !dirty} onClick={() => setDraft(cloneLayout(saved))}>
          Undo changes
        </button>
        <button
          className="ghost"
          disabled={busy}
          title="Replace the rooms with one room per main folder of the project"
          onClick={() => {
            if (window.confirm('Replace all rooms with the project\'s main folders? Your names and links are lost.')) void run(() => api.autoLayout(projectId), 'Rooms made from the folders.');
          }}
        >
          Make from folders
        </button>
      </div>
      {message && <p className={message.ok ? 'ok-text' : 'error-text'}>{message.text}</p>}
      <p className="hint">
        Rooms only follow folders: the app reads the folder structure and never changes your project. Work outside every linked folder happens in
        headquarters.
      </p>
    </aside>
  );
}
