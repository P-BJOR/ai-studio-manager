import type {
  Activity,
  Agent,
  Blocker,
  EventSummary,
  Health,
  Project,
  Session,
  Snapshot,
  Task,
} from './state.ts';
import type { DepartmentRule, InventorySummary, Note } from './inventory.ts';
import type { Delegation, DelegationEvent } from './delegation.ts';

export const DEFAULT_PORT = 47821;

export type Delta =
  | { entity: 'project'; op: 'upsert'; data: Project }
  | { entity: 'project'; op: 'remove'; id: string }
  | { entity: 'session'; op: 'upsert'; data: Session }
  | { entity: 'session'; op: 'remove'; id: string }
  | { entity: 'agent'; op: 'upsert'; data: Agent }
  | { entity: 'agent'; op: 'remove'; id: string }
  | { entity: 'blocker'; op: 'upsert'; data: Blocker }
  | { entity: 'activity'; op: 'upsert'; data: Activity }
  | { entity: 'task'; op: 'upsert'; data: Task }
  | { entity: 'event'; op: 'append'; data: EventSummary }
  | { entity: 'health'; op: 'upsert'; data: Health }
  | { entity: 'inventory'; op: 'upsert'; data: InventorySummary }
  | { entity: 'inventory'; op: 'remove'; id: string }
  | { entity: 'rule'; op: 'upsert'; data: DepartmentRule }
  | { entity: 'rule'; op: 'remove'; id: string }
  | { entity: 'note'; op: 'upsert'; data: Note }
  | { entity: 'note'; op: 'remove'; id: string }
  | { entity: 'delegation'; op: 'upsert'; data: Delegation }
  | { entity: 'delegation'; op: 'remove'; id: string }
  | { entity: 'delegationEvent'; op: 'append'; data: DelegationEvent };

export type ServerMessage =
  | { type: 'snapshot'; data: Snapshot }
  | { type: 'deltas'; deltas: Delta[] }
  | { type: 'reset' };
