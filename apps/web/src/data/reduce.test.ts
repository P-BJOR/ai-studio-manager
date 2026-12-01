import { describe, expect, it } from 'vitest';
import type { Activity, Agent } from '@asm/shared';
import { applyDeltas, emptyState, MAX_EVENTS } from './reduce.ts';

const agent = (id: string, state: Agent['state']): Agent => ({
  agentId: id,
  sessionId: 's',
  parentAgentId: null,
  agentType: null,
  isMain: true,
  state,
  stateProvenance: 'observed',
  departmentId: null,
  currentTool: null,
  currentTarget: null,
  lastEventAt: 1,
  startedAt: 1,
  endedAt: null,
  provenance: 'observed',
});

const act = (id: number, startedAt: number, ok: boolean | null = null): Activity => ({
  id,
  agentId: 'a',
  sessionId: 's',
  toolName: 'Read',
  toolUseId: null,
  target: null,
  commandHead: null,
  departmentId: 'hq',
  startedAt,
  endedAt: null,
  ok,
  provenance: 'observed',
});

describe('applyDeltas', () => {
  it('upserts and removes entities immutably', () => {
    const s1 = applyDeltas(emptyState, [{ entity: 'agent', op: 'upsert', data: agent('a', 'idle') }]);
    const s2 = applyDeltas(s1, [{ entity: 'agent', op: 'upsert', data: agent('a', 'working') }]);
    expect(s1.agents.a?.state).toBe('idle');
    expect(s2.agents.a?.state).toBe('working');
    const s3 = applyDeltas(s2, [{ entity: 'agent', op: 'remove', id: 'a' }]);
    expect(s3.agents.a).toBeUndefined();
  });

  it('replaces updated activities in place and keeps newest first', () => {
    const s1 = applyDeltas(emptyState, [
      { entity: 'activity', op: 'upsert', data: act(1, 10) },
      { entity: 'activity', op: 'upsert', data: act(2, 20) },
    ]);
    expect(s1.activities.map((a) => a.id)).toEqual([2, 1]);
    const s2 = applyDeltas(s1, [{ entity: 'activity', op: 'upsert', data: act(1, 10, true) }]);
    expect(s2.activities.map((a) => a.id)).toEqual([2, 1]);
    expect(s2.activities[1]?.ok).toBe(true);
  });

  it('ignores events already present (snapshot/delta overlap)', () => {
    const e = { eventId: 'x', receivedAt: 1, emittedAt: 1, hook: 'Stop', sessionId: 's', agentId: null, toolName: null, source: 'hook' };
    const s1 = applyDeltas(emptyState, [{ entity: 'event', op: 'append', data: e }]);
    const s2 = applyDeltas(s1, [{ entity: 'event', op: 'append', data: e }, { entity: 'event', op: 'append', data: e }]);
    expect(s2.events).toHaveLength(1);
  });

  it('caps the event feed', () => {
    const deltas = Array.from({ length: MAX_EVENTS + 50 }, (_, i) => ({
      entity: 'event' as const,
      op: 'append' as const,
      data: { eventId: String(i), receivedAt: i, emittedAt: i, hook: 'Stop', sessionId: 's', agentId: null, toolName: null, source: 'hook' },
    }));
    const s = applyDeltas(emptyState, deltas);
    expect(s.events).toHaveLength(MAX_EVENTS);
    expect(s.events[0]?.eventId).toBe(String(MAX_EVENTS + 49));
  });
});

describe('V0.4 entities', () => {
  it('upserts and removes inventories, rules and notes', () => {
    const inv = { projectId: 'p1', scannedAt: 1, scanning: false, files: 3, bytes: 9, truncated: false, error: null, byDepartment: {}, byKind: {}, recent: [], provenance: 'observed' as const };
    const rule = { id: 'r1', projectId: 'p1', priority: 0, pattern: 'Assets/**', departmentId: 'props' as const, createdAt: 1 };
    const note = { id: 'n1', projectId: null, departmentId: null, text: 'hi', status: 'open' as const, createdAt: 1, updatedAt: 1 };
    const a = applyDeltas(emptyState, [
      { entity: 'inventory', op: 'upsert', data: inv },
      { entity: 'rule', op: 'upsert', data: rule },
      { entity: 'note', op: 'upsert', data: note },
    ]);
    expect(a.inventories.p1!.files).toBe(3);
    expect(a.rules.r1!.pattern).toBe('Assets/**');
    expect(a.notes.n1!.text).toBe('hi');
    expect(emptyState.notes).toEqual({});
    const b = applyDeltas(a, [
      { entity: 'inventory', op: 'remove', id: 'p1' },
      { entity: 'rule', op: 'remove', id: 'r1' },
      { entity: 'note', op: 'remove', id: 'n1' },
    ]);
    expect([b.inventories, b.rules, b.notes]).toEqual([{}, {}, {}]);
  });
});

describe('V0.5 delegations', () => {
  it('tracks delegations and streams their progress without duplicates', () => {
    const d = { id: 'd1', projectId: 'p', departmentId: null, order: 'x', mode: 'plan' as const, status: 'running' as const, sessionId: null, createdAt: 1, startedAt: 1, endedAt: null, exitCode: null, resultText: null, turns: null, error: null };
    const ev = { id: 7, delegationId: 'd1', seq: 1, at: 2, kind: 'text' as const, text: 'hello', tool: null };
    const a = applyDeltas(emptyState, [
      { entity: 'delegation', op: 'upsert', data: d },
      { entity: 'delegationEvent', op: 'append', data: ev },
      { entity: 'delegationEvent', op: 'append', data: ev },
    ]);
    expect(a.delegations.d1!.status).toBe('running');
    expect(a.delegationEvents.d1).toHaveLength(1);
    const b = applyDeltas(a, [{ entity: 'delegation', op: 'remove', id: 'd1' }]);
    expect(b.delegations).toEqual({});
    expect(b.delegationEvents).toEqual({});
  });
});
