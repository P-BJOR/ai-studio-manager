import { roomInfo } from '../ui/rooms.ts';
import { visibleAgents } from '../data/selectors.ts';
import { useStore } from '../data/store.ts';
import { delegationOfSession } from '../data/selectors.ts';
import { ProvenanceBadge, StateBadge } from '../ui/Badges.tsx';
import { agentLabel, entrypointLabel, fileName, relTime, useNow } from '../ui/format.ts';

export function AgentTable() {
  const state = useStore();
  const now = useNow();
  const agents = visibleAgents(state, state.city, state.showOffline);

  return (
    <section className="panel agents">
      <h2>
        Agents
        <label className="toggle">
          <input type="checkbox" checked={state.showOffline} onChange={(e) => state.setShowOffline(e.target.checked)} /> show offline
        </label>
      </h2>
      {agents.length === 0 ? (
        <p className="empty">
          No agents online. Start a Claude Code session with the monitor plugin installed, or press <b>Start demo</b>.
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Agent</th>
              <th>State</th>
              <th>Department</th>
              <th>Current activity</th>
              <th>City</th>
              <th>Last event</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => {
              const session = state.sessions[a.sessionId];
              const project = session?.projectId ? state.projects[session.projectId] : undefined;
              return (
                <tr
                  key={a.agentId}
                  className={`${a.isMain ? 'main' : 'sub'} ${state.selectedAgentId === a.agentId ? 'selected' : ''}`}
                  onClick={() => state.selectAgent(a.agentId)}
                >
                  <td>
                    <span className="agent-name">{!a.isMain && '└ '}{agentLabel(a, session)}</span>
                    {a.isMain && session?.entrypoint && <span className="tag">{entrypointLabel(session.entrypoint)}</span>}
                    {a.isMain && delegationOfSession(state, a.sessionId) && (
                      <span className="badge kind-cmd" title="Started from the command center">CMD</span>
                    )}
                  </td>
                  <td>
                    <StateBadge state={a.state} />
                    {a.stateProvenance !== a.provenance && <ProvenanceBadge value={a.stateProvenance} />}
                  </td>
                  <td>{a.departmentId ? roomInfo(project?.layout, a.departmentId).name : '—'}</td>
                  <td className="activity-cell">
                    {a.currentTool ? (
                      <>
                        <b>{a.currentTool}</b> {fileName(a.currentTarget)}
                      </>
                    ) : (
                      <span className="hint">—</span>
                    )}
                  </td>
                  <td>{project?.name ?? <span className="hint">unassigned</span>}</td>
                  <td>{relTime(a.lastEventAt, now)}</td>
                  <td>
                    <ProvenanceBadge value={a.provenance} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
