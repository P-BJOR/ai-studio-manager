import type { Delegation } from '@asm/shared';
import type { Agent, Blocker, Session } from '@asm/shared';
import type { LiveState } from './reduce.ts';
import type { CityFilter } from './store.ts';

export function sessionMatches(session: Session | undefined, city: CityFilter): boolean {
  if (city.kind === 'all') return true;
  if (!session) return false;
  if (city.kind === 'unassigned') return session.projectId === null;
  return session.projectId === city.id;
}

export function visibleAgents(state: LiveState, city: CityFilter, showOffline: boolean): Agent[] {
  return Object.values(state.agents)
    .filter((a) => (showOffline ? true : a.state !== 'offline'))
    .filter((a) => sessionMatches(state.sessions[a.sessionId], city))
    .sort((a, b) => {
      if (a.sessionId !== b.sessionId) {
        const sa = state.sessions[a.sessionId]?.lastEventAt ?? 0;
        const sb = state.sessions[b.sessionId]?.lastEventAt ?? 0;
        return sb - sa;
      }
      if (a.isMain !== b.isMain) return a.isMain ? -1 : 1;
      return b.lastEventAt - a.lastEventAt;
    });
}

export function openBlockers(state: LiveState, city: CityFilter): Blocker[] {
  return Object.values(state.blockers)
    .filter((b) => b.closedAt === null && sessionMatches(state.sessions[b.sessionId], city))
    .sort((a, b) => b.openedAt - a.openedAt);
}

export function cityStats(state: LiveState, city: CityFilter) {
  const agents = Object.values(state.agents).filter(
    (a) => a.state !== 'offline' && sessionMatches(state.sessions[a.sessionId], city),
  );
  return {
    active: agents.filter((a) => a.state === 'working' || a.state === 'thinking').length,
    online: agents.length,
    blockers: openBlockers(state, city).length,
  };
}

/** The command-center delegation that started a Claude Code session, if any (V0.5). */
export function delegationOfSession(state: Pick<LiveState, 'delegations'>, sessionId: string): Delegation | undefined {
  return Object.values(state.delegations).find((d) => d.sessionId === sessionId);
}
