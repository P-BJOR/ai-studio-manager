import type { DepartmentId } from '@asm/shared';
import { layoutOf, roomsOf } from '../ui/rooms.ts';
import { openBlockers, sessionMatches, visibleAgents } from '../data/selectors.ts';
import { useStore } from '../data/store.ts';
import { agentLabel, STATE_ICON, useNow } from '../ui/format.ts';

const HOUR = 60 * 60 * 1000;

/** 2D precursor of the 3D city: one tile per department building. */
export function DepartmentGrid() {
  const state = useStore();
  const now = useNow(5000);
  const agents = visibleAgents(state, state.city, false);
  const blockedAgents = new Set(openBlockers(state, state.city).map((b) => b.agentId));
  const recent = state.activities.filter((a) => now - a.startedAt < HOUR && sessionMatches(state.sessions[a.sessionId], state.city));

  const byDept = new Map<DepartmentId, typeof agents>();
  for (const a of agents) {
    if (!a.departmentId || a.state === 'idle') continue;
    const list = byDept.get(a.departmentId) ?? [];
    list.push(a);
    byDept.set(a.departmentId, list);
  }

  return (
    <section className="panel departments">
      <h2>
        Departments <span className="hint">· where agents are working (department mapping is inferred from file paths)</span>
      </h2>
      <div className="dept-grid">
        {roomsOf(layoutOf(state.city.kind === 'project' ? state.projects[state.city.id] : null)).map((d) => {
          const here = byDept.get(d.id) ?? [];
          const blocked = here.some((a) => blockedAgents.has(a.agentId));
          const count = recent.filter((a) => a.departmentId === d.id).length;
          const status = blocked ? 'blocked' : here.length > 0 ? 'active' : count > 0 ? 'recent' : 'idle';
          return (
            <div key={d.id} className={`dept dept-${status}`} title={d.description}>
              <div className="dept-head">
                <span className="dept-short">{d.short}</span>
                <button
                  className="dept-name link-plain"
                  onClick={() =>
                    state.selectDepartment({
                      cityKey: state.city.kind === 'project' ? state.city.id : state.city.kind === 'unassigned' ? 'unassigned' : null,
                      departmentId: d.id,
                    })
                  }
                >
                  {d.name}
                </button>
                {blocked && <span className="dept-flag" aria-label="blocked">⚑</span>}
              </div>
              <div className="dept-agents">
                {here.length === 0 ? (
                  <span className="hint">{status === 'recent' ? 'recent activity' : 'no agents'}</span>
                ) : (
                  here.map((a) => (
                    <button key={a.agentId} className={`chip state-${a.state}`} onClick={() => state.selectAgent(a.agentId)}>
                      <span aria-hidden="true">{STATE_ICON[a.state]}</span> {agentLabel(a, state.sessions[a.sessionId])}
                    </button>
                  ))
                )}
              </div>
              <div className="dept-foot">{count} tool calls / 1h</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
