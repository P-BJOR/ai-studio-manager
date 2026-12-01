import type { DepartmentId } from '@asm/shared';
import { roomInfo } from '../ui/rooms.ts';
import { useStore } from '../data/store.ts';
import { ProvenanceBadge, StateBadge } from '../ui/Badges.tsx';
import { agentLabel, fileName, relTime, useNow } from '../ui/format.ts';
import { UNASSIGNED_KEY } from '../world/model.ts';
import { AssetList } from './AssetList.tsx';

/** Detail drawer for a department building (opened from the 3D city or the 2D grid). */
export function DepartmentDetail() {
  const state = useStore();
  const now = useNow();
  const sel = state.selectedDepartment;
  if (!sel) return null;
  const project = sel.cityKey && sel.cityKey !== UNASSIGNED_KEY ? state.projects[sel.cityKey] : undefined;
  const dept = roomInfo(project?.layout, sel.departmentId as DepartmentId);
  const inCity = (sessionId: string) => {
    if (sel.cityKey === null) return true;
    const projectId = state.sessions[sessionId]?.projectId ?? null;
    return sel.cityKey === UNASSIGNED_KEY ? projectId === null : projectId === sel.cityKey;
  };
  const cityName = sel.cityKey === null ? 'All cities' : sel.cityKey === UNASSIGNED_KEY ? 'Unassigned district' : (state.projects[sel.cityKey]?.name ?? 'Unknown city');
  const agents = Object.values(state.agents).filter(
    (a) => a.state !== 'offline' && a.state !== 'idle' && a.departmentId === sel.departmentId && inCity(a.sessionId),
  );
  const activities = state.activities.filter((a) => a.departmentId === sel.departmentId && inCity(a.sessionId)).slice(0, 40);
  const notes = Object.values(state.notes).filter(
    (n) => n.status === 'open' && n.departmentId === sel.departmentId && (sel.cityKey === null || n.projectId === null || n.projectId === sel.cityKey),
  );

  return (
    <aside className="detail" aria-label="Department details">
      <div className="detail-head">
        <h2>
          <span className="dept-short">{dept.short}</span> {dept.name}
        </h2>
        <button className="ghost" onClick={() => state.selectDepartment(null)} aria-label="Close details">✕</button>
      </div>
      <p className="hint">{dept.description}</p>
      <dl>
        <dt>City</dt>
        <dd>{cityName}</dd>
        <dt>Agents here</dt>
        <dd>{agents.length}</dd>
        <dt>Mapping</dt>
        <dd>
          <ProvenanceBadge value="inferred" /> {project?.layout ? 'from the folder linked to this room' : 'from file paths and agent types'}
        </dd>
      </dl>

      <h3>Agents working here</h3>
      {agents.length === 0 ? (
        <p className="hint">Nobody is working here right now.</p>
      ) : (
        <ul className="plain">
          {agents.map((a) => (
            <li key={a.agentId}>
              <button className="link" onClick={() => state.selectAgent(a.agentId)}>
                {agentLabel(a, state.sessions[a.sessionId])}
              </button>{' '}
              <StateBadge state={a.state} />
              {a.currentTool && (
                <span className="hint">
                  {' '}
                  {a.currentTool} {fileName(a.currentTarget)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3>Recent activity</h3>
      {activities.length === 0 ? (
        <p className="hint">No tool calls recorded for this department.</p>
      ) : (
        <ol className="activity-list">
          {activities.map((a) => (
            <li key={a.id} className={a.ok === false ? 'failed' : ''}>
              <span className="event-time">{relTime(a.startedAt, now)}</span>
              <b>{a.toolName}</b>
              <span className="mono" title={a.target ?? ''}>{fileName(a.target)}</span>
              <span>{a.ok === null ? '…' : a.ok ? '✓' : '✖'}</span>
              {a.provenance === 'demo' && <span className="badge prov prov-demo">DEMO</span>}
            </li>
          ))}
        </ol>
      )}

      <h3>Director notes</h3>
      {notes.length === 0 ? (
        <p className="hint">
          No open notes. <button className="link" onClick={() => state.setView('board')}>Open the task board</button>
        </p>
      ) : (
        <ul className="plain notes-mini">
          {notes.map((n) => (
            <li key={n.id}>📝 {n.text}</li>
          ))}
        </ul>
      )}

      <h3>{sel.departmentId === 'warehouse' && !project?.layout ? 'Asset inventory (all departments)' : 'Files'}</h3>
      {project ? (
        <AssetList projectId={project.id} department={sel.departmentId === 'warehouse' && !project?.layout ? null : (sel.departmentId as DepartmentId)} />
      ) : (
        <p className="hint">Select a registered project to see its files.</p>
      )}
    </aside>
  );
}
