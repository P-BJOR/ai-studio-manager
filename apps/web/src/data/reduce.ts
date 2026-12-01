import type {
  Activity,
  Agent,
  Blocker,
  Delegation,
  DelegationEvent,
  Delta,
  DepartmentRule,
  EventSummary,
  InventorySummary,
  Note,
  Health,
  Project,
  ServerMessage,
  Session,
  Snapshot,
  Task,
} from '@asm/shared';

export const MAX_ACTIVITIES = 400;
export const MAX_EVENTS = 200;
export const MAX_DELEGATION_EVENTS = 2000;

export interface LiveState {
  loaded: boolean;
  serverTimeOffset: number;
  health: Health | null;
  projects: Record<string, Project>;
  sessions: Record<string, Session>;
  agents: Record<string, Agent>;
  blockers: Record<number, Blocker>;
  activities: Activity[];
  tasks: Record<string, Task>;
  events: EventSummary[];
  /** V0.4: inventory summary per project id. */
  inventories: Record<string, InventorySummary>;
  rules: Record<string, DepartmentRule>;
  notes: Record<string, Note>;
  /** V0.5: delegations by id, and the progress of those the client has loaded or seen streaming. */
  delegations: Record<string, Delegation>;
  delegationEvents: Record<string, DelegationEvent[]>;
}

export const emptyState: LiveState = {
  loaded: false,
  serverTimeOffset: 0,
  health: null,
  projects: {},
  sessions: {},
  agents: {},
  blockers: {},
  activities: [],
  tasks: {},
  events: [],
  inventories: {},
  rules: {},
  notes: {},
  delegations: {},
  delegationEvents: {},
};

const byKey = <T,>(xs: T[], key: (x: T) => string | number): Record<string, T> =>
  Object.fromEntries(xs.map((x) => [key(x), x]));

export function fromSnapshot(s: Snapshot, now = Date.now()): LiveState {
  return {
    loaded: true,
    serverTimeOffset: s.serverTime - now,
    health: s.health,
    projects: byKey(s.projects, (p) => p.id),
    sessions: byKey(s.sessions, (x) => x.sessionId),
    agents: byKey(s.agents, (a) => a.agentId),
    blockers: byKey(s.blockers, (b) => b.id),
    activities: s.activities,
    tasks: byKey(s.tasks, (t) => t.id),
    events: s.events,
    inventories: byKey(s.inventories ?? [], (x) => x.projectId),
    rules: byKey(s.rules ?? [], (r) => r.id),
    notes: byKey(s.notes ?? [], (x) => x.id),
    delegations: byKey(s.delegations ?? [], (x) => x.id),
    delegationEvents: {},
  };
}

/** Pure, immutable application of server deltas. */
export function applyDeltas(state: LiveState, deltas: Delta[]): LiveState {
  const next: LiveState = {
    ...state,
    projects: { ...state.projects },
    sessions: { ...state.sessions },
    agents: { ...state.agents },
    blockers: { ...state.blockers },
    tasks: { ...state.tasks },
    inventories: { ...state.inventories },
    rules: { ...state.rules },
    notes: { ...state.notes },
    delegations: { ...state.delegations },
    delegationEvents: { ...state.delegationEvents },
  };
  let activities = state.activities;
  let events = state.events;
  const touchedActivities = new Map<number, Activity>();
  const newEvents: EventSummary[] = [];

  for (const d of deltas) {
    switch (d.entity) {
      case 'project':
        if (d.op === 'upsert') next.projects[d.data.id] = d.data;
        else delete next.projects[d.id];
        break;
      case 'session':
        if (d.op === 'upsert') next.sessions[d.data.sessionId] = d.data;
        else delete next.sessions[d.id];
        break;
      case 'agent':
        if (d.op === 'upsert') next.agents[d.data.agentId] = d.data;
        else delete next.agents[d.id];
        break;
      case 'blocker':
        next.blockers[d.data.id] = d.data;
        break;
      case 'task':
        next.tasks[d.data.id] = d.data;
        break;
      case 'activity':
        touchedActivities.set(d.data.id, d.data);
        break;
      case 'event':
        // A delta batch can repeat events already contained in the snapshot sent on connect.
        if (!state.events.some((e) => e.eventId === d.data.eventId) && !newEvents.some((e) => e.eventId === d.data.eventId)) {
          newEvents.push(d.data);
        }
        break;
      case 'health':
        next.health = d.data;
        break;
      case 'inventory':
        if (d.op === 'upsert') next.inventories[d.data.projectId] = d.data;
        else delete next.inventories[d.id];
        break;
      case 'rule':
        if (d.op === 'upsert') next.rules[d.data.id] = d.data;
        else delete next.rules[d.id];
        break;
      case 'note':
        if (d.op === 'upsert') next.notes[d.data.id] = d.data;
        else delete next.notes[d.id];
        break;
      case 'delegation':
        if (d.op === 'upsert') next.delegations[d.data.id] = d.data;
        else {
          delete next.delegations[d.id];
          delete next.delegationEvents[d.id];
        }
        break;
      case 'delegationEvent': {
        const list = next.delegationEvents[d.data.delegationId] ?? [];
        if (!list.some((e) => e.id === d.data.id)) next.delegationEvents[d.data.delegationId] = [...list, d.data].slice(-MAX_DELEGATION_EVENTS);
        break;
      }
    }
  }

  if (touchedActivities.size > 0) {
    const replaced = activities.map((a) => {
      const t = touchedActivities.get(a.id);
      if (t) touchedActivities.delete(a.id);
      return t ?? a;
    });
    const added = [...touchedActivities.values()];
    activities = [...added, ...replaced].sort((a, b) => b.startedAt - a.startedAt || b.id - a.id).slice(0, MAX_ACTIVITIES);
  }
  if (newEvents.length > 0) {
    events = [...newEvents.reverse(), ...events].slice(0, MAX_EVENTS);
    if (next.health) {
      const hookEvents = newEvents.filter((e) => e.source === 'hook');
      next.health = {
        ...next.health,
        eventsTotal: next.health.eventsTotal + newEvents.length,
        lastHookEventAt: hookEvents.length > 0 ? Math.max(next.health.lastHookEventAt ?? 0, ...hookEvents.map((e) => e.receivedAt)) : next.health.lastHookEventAt,
      };
    }
  }
  next.activities = activities;
  next.events = events;
  return next;
}

export function reduceMessage(state: LiveState, msg: ServerMessage): LiveState {
  if (msg.type === 'snapshot') return fromSnapshot(msg.data);
  if (msg.type === 'deltas') return applyDeltas(state, msg.deltas);
  return state;
}
