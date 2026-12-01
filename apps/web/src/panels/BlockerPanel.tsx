import { openBlockers } from '../data/selectors.ts';
import { useStore } from '../data/store.ts';
import { ProvenanceBadge } from '../ui/Badges.tsx';
import { agentLabel, BLOCKER_LABEL, relTime, useNow } from '../ui/format.ts';

export function BlockerPanel() {
  const state = useStore();
  const now = useNow();
  const blockers = openBlockers(state, state.city);

  return (
    <section className="panel blockers">
      <h2>
        Blockers <span className="count">{blockers.length}</span>
      </h2>
      {blockers.length === 0 ? (
        <p className="empty">Nothing is waiting for you.</p>
      ) : (
        <ul>
          {blockers.map((b) => {
            const agent = state.agents[b.agentId];
            return (
              <li key={b.id} className={`blocker blocker-${b.kind}`} onClick={() => state.selectAgent(b.agentId)}>
                <div className="blocker-head">
                  <span aria-hidden="true">⚑</span> <b>{BLOCKER_LABEL[b.kind]}</b>
                  {b.detail && <span className="hint"> · {b.detail}</span>}
                  <ProvenanceBadge value={b.provenance} />
                </div>
                <div className="blocker-sub">
                  {agent ? agentLabel(agent, state.sessions[agent.sessionId]) : b.agentId} · {relTime(b.openedAt, now)}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
