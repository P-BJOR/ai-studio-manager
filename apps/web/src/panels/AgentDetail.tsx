import { roomInfo } from '../ui/rooms.ts';
import { useStore } from '../data/store.ts';
import { delegationOfSession } from '../data/selectors.ts';
import { ProvenanceBadge, StateBadge } from '../ui/Badges.tsx';
import { agentLabel, BLOCKER_LABEL, entrypointLabel, fileName, relTime, useNow } from '../ui/format.ts';

export function AgentDetail() {
  const state = useStore();
  const now = useNow();
  const agent = state.selectedAgentId ? state.agents[state.selectedAgentId] : undefined;
  if (!agent) return null;
  const session = state.sessions[agent.sessionId];
  const project = session?.projectId ? state.projects[session.projectId] : undefined;
  const activities = state.activities.filter((a) => a.agentId === agent.agentId).slice(0, 40);
  const blockers = Object.values(state.blockers)
    .filter((b) => b.agentId === agent.agentId)
    .sort((a, b) => b.openedAt - a.openedAt)
    .slice(0, 10);
  const children = Object.values(state.agents).filter((a) => a.parentAgentId === agent.agentId);

  return (
    <aside className="detail" aria-label="Agent details">
      <div className="detail-head">
        <h2>{agentLabel(agent, session)}</h2>
        <button className="ghost" onClick={() => state.selectAgent(null)} aria-label="Close details">✕</button>
      </div>
      <dl>
        <dt>State</dt>
        <dd>
          <StateBadge state={agent.state} /> <ProvenanceBadge value={agent.stateProvenance} />
        </dd>
        <dt>Record</dt>
        <dd>
          <ProvenanceBadge value={agent.provenance} />
        </dd>
        <dt>Role</dt>
        <dd>{agent.isMain ? 'Main session agent' : `Subagent (${agent.agentType ?? 'unknown type'})`}</dd>
        {delegationOfSession(state, agent.sessionId) && (
          <>
            <dt>Started by</dt>
            <dd>
              <span className="badge kind-cmd">CMD</span> the command center{' '}
              <button className="link" onClick={() => state.openDelegation(delegationOfSession(state, agent.sessionId)!.id)}>
                Open the order
              </button>
            </dd>
          </>
        )}
        <dt>Department</dt>
        <dd>{agent.departmentId ? roomInfo(project?.layout, agent.departmentId).name : '—'} <span className="hint">(inferred)</span></dd>
        <dt>City</dt>
        <dd>{project?.name ?? 'Unassigned'}</dd>
        <dt>Working dir</dt>
        <dd className="mono">{session?.cwd ?? '—'}</dd>
        <dt>Client</dt>
        <dd>{entrypointLabel(session?.entrypoint ?? null) || '—'} {session?.model && <span className="tag">{session.model}</span>}</dd>
        <dt>Permission mode</dt>
        <dd>{session?.permissionMode ?? '—'}</dd>
        <dt>Started</dt>
        <dd>{relTime(agent.startedAt, now)}</dd>
        <dt>Session id</dt>
        <dd className="mono">{agent.sessionId}</dd>
      </dl>

      {children.length > 0 && (
        <>
          <h3>Subagents</h3>
          <ul className="plain">
            {children.map((c) => (
              <li key={c.agentId}>
                <button className="link" onClick={() => state.selectAgent(c.agentId)}>
                  {agentLabel(c, session)}
                </button>{' '}
                <StateBadge state={c.state} />
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>Blockers</h3>
      {blockers.length === 0 ? (
        <p className="hint">None.</p>
      ) : (
        <ul className="plain">
          {blockers.map((b) => (
            <li key={b.id}>
              {BLOCKER_LABEL[b.kind]} · {b.closedAt ? `resolved ${relTime(b.closedAt, now)}` : <b>open</b>}
            </li>
          ))}
        </ul>
      )}

      <h3>Recent activity</h3>
      {activities.length === 0 ? (
        <p className="hint">No tool calls recorded.</p>
      ) : (
        <ol className="activity-list">
          {activities.map((a) => (
            <li key={a.id} className={a.ok === false ? 'failed' : ''}>
              <span className="event-time">{relTime(a.startedAt, now)}</span>
              <b>{a.toolName}</b>
              {a.commandHead && <span className="tag">{a.commandHead}</span>}
              <span className="mono" title={a.target ?? ''}>{fileName(a.target)}</span>
              <span className="hint">{roomInfo(project?.layout, a.departmentId).short}</span>
              <span>{a.ok === null ? '…' : a.ok ? '✓' : '✖'}</span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
