import type { DepartmentId } from './departments.ts';

/**
 * Command center (V0.5, ADR-033): Claude Code sessions the Director starts from the app.
 * `plan` = read and plan only (`--permission-mode plan`); `edit` = may edit files (`acceptEdits`).
 * Shell tools are always disallowed for these sessions.
 */
export const DELEGATION_MODES = ['plan', 'edit'] as const;
export type DelegationMode = (typeof DELEGATION_MODES)[number];

export const DELEGATION_STATUSES = ['starting', 'running', 'completed', 'failed', 'stopped', 'interrupted'] as const;
export type DelegationStatus = (typeof DELEGATION_STATUSES)[number];

export function isDelegationActive(status: DelegationStatus): boolean {
  return status === 'starting' || status === 'running';
}

export interface Delegation {
  id: string;
  projectId: string;
  departmentId: DepartmentId | null;
  /** The Director's order, as written. */
  order: string;
  mode: DelegationMode;
  status: DelegationStatus;
  /** Claude Code session id, known once the session has started. */
  sessionId: string | null;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  exitCode: number | null;
  /** Final answer of the session (secrets scrubbed, capped). */
  resultText: string | null;
  turns: number | null;
  error: string | null;
}

export type DelegationEventKind = 'system' | 'text' | 'tool' | 'tool_result' | 'result' | 'error' | 'stderr';

/** One step of a delegated session's progress (stored in the app database, secrets scrubbed). */
export interface DelegationEvent {
  id: number;
  delegationId: string;
  seq: number;
  at: number;
  kind: DelegationEventKind;
  text: string;
  tool: string | null;
}

/** Append-only record of the Director's actions that reach outside the app database. */
export interface AuditEntry {
  id: number;
  at: number;
  action: 'delegation.start' | 'delegation.stop' | 'delegation.delete' | 'monitor.install' | 'monitor.uninstall' | 'data.export' | 'data.purge';
  projectId: string | null;
  delegationId: string | null;
  /** JSON with the details (mode, folder, department, order). */
  detail: string;
}
