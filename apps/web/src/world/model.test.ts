import { describe, expect, it } from 'vitest';
import type { Agent, Blocker, Project, Session } from '@asm/shared';
import { emptyState, type LiveState } from '../data/reduce.ts';
import { departmentPosition, hqLobbyPosition, loungePosition, worldToCell } from '@asm/world-kit';
import { buildWorld, outfitFor, UNASSIGNED_KEY } from './model.ts';

const project = (id: string, createdAt: number, isDemo = false): Project => ({ id, name: id, rootPath: `C:/${id}`, citySeed: createdAt, createdAt, isDemo });
const session = (id: string, projectId: string | null): Session => ({
  sessionId: id, projectId, cwd: null, entrypoint: null, model: null, name: `S ${id}`, permissionMode: null, registryStatus: null,
  startedAt: 1, lastEventAt: 1, endedAt: null, provenance: 'observed',
});
const agent = (id: string, sessionId: string, state: Agent['state'], departmentId: Agent['departmentId']): Agent => ({
  agentId: id, sessionId, parentAgentId: null, agentType: null, isMain: id === sessionId, state, stateProvenance: 'observed',
  departmentId, currentTool: null, currentTarget: null, lastEventAt: 1, startedAt: 1, endedAt: null, provenance: 'observed',
});

function stateWith(partial: Partial<LiveState>): LiveState {
  return { ...emptyState, loaded: true, ...partial };
}

describe('buildWorld', () => {
  const base = stateWith({
    projects: { b: project('b', 2), a: project('a', 1), d: project('d', 0, true) },
    sessions: { s1: session('s1', 'a'), s2: session('s2', null), s3: session('s3', 'a') },
    agents: {
      s1: agent('s1', 's1', 'working', 'ui'),
      s2: agent('s2', 's2', 'idle', null),
      s3: agent('s3', 's3', 'idle', 'ui'),
      gone: agent('gone', 's1', 'offline', 'qa'),
    },
  });

  it('orders cities: real by creation, then demo, then the unassigned district (B1)', () => {
    const w = buildWorld(base, 10);
    expect(w.cities.map((c) => c.key)).toEqual(['a', 'b', 'd', UNASSIGNED_KEY]);
    expect(w.cities[0]!.buildings).toHaveLength(13);
    expect(w.cities.at(-1)!.buildings).toHaveLength(0);
  });

  it('is stable: same state gives identical positions', () => {
    expect(buildWorld(base, 10)).toEqual(buildWorld(base, 10));
  });

  it('marks a building active when a working agent is there, and gathers idle agents at the fountain (B2, B3)', () => {
    const w = buildWorld(base, 10);
    const ui = w.cities[0]!.buildings.find((b) => b.departmentId === 'ui')!;
    expect(ui.status).toBe('active');
    expect(ui.agentCount).toBe(1);
    const s3 = w.agents.find((a) => a.agentId === 's3')!;
    expect(s3.departmentId).toBeNull(); // idle agents gather around the fountain in the park
    const lounge = loungePosition(w.cities[0]!.layout);
    expect(Math.hypot(s3.x - lounge.x, s3.z - lounge.z)).toBeCloseTo(w.cities[0]!.layout.gatherRadius, 1);
    expect([s3.faceX, s3.faceZ]).toEqual([lounge.x, lounge.z]);
    expect(w.cities[0]!.buildings.find((b) => b.departmentId === 'hq')!.status).toBe('idle');
    expect(w.agents.find((a) => a.agentId === 'gone')).toBeUndefined(); // offline agents are not drawn
    expect(w.agents.find((a) => a.agentId === 's2')!.cityKey).toBe(UNASSIGNED_KEY);
  });

  it('marks a building blocked when an agent there has an open blocker', () => {
    const blocker: Blocker = { id: 1, agentId: 's1', sessionId: 's1', kind: 'permission', detail: null, openedAt: 1, closedAt: null, provenance: 'observed' };
    const w = buildWorld({ ...base, blockers: { 1: blocker } }, 10);
    expect(w.cities[0]!.buildings.find((b) => b.departmentId === 'ui')!.status).toBe('blocked');
    expect(w.cities[0]!.blockers).toBe(1);
    expect(w.agents.find((a) => a.agentId === 's1')!.blocked).toBe(true);
  });

  it('moves an agent when its department changes (B3)', () => {
    const w1 = buildWorld(base, 10);
    const moved = { ...base, agents: { ...base.agents, s1: agent('s1', 's1', 'working', 'qa') } };
    const w2 = buildWorld(moved, 10);
    const p1 = w1.agents.find((a) => a.agentId === 's1')!;
    const p2 = w2.agents.find((a) => a.agentId === 's1')!;
    expect(p2.departmentId).toBe('qa');
    expect(Math.hypot(p1.x - p2.x, p1.z - p2.z)).toBeGreaterThan(1);
  });
});

describe('V0.3 living city', () => {
  const live = stateWith({
    projects: { a: project('a', 1) },
    sessions: { s1: session('s1', 'a') },
    agents: {
      s1: agent('s1', 's1', 'working', 'ui'),
      sub1: { ...agent('sub1', 's1', 'working', 'qa'), isMain: false, parentAgentId: 's1', agentType: 'Explore' },
      sub2: { ...agent('sub2', 's1', 'thinking', null), isMain: false, parentAgentId: 's1', agentType: 'Explore' },
      orphan: { ...agent('orphan', 's1', 'working', 'qa'), isMain: false, parentAgentId: 'gone', agentType: 'Plan' },
    },
  });

  it('subagents follow their live parent in formation, in the parent shade', () => {
    const w = buildWorld(live, 10);
    const parent = w.agents.find((x) => x.agentId === 's1')!;
    const subs = w.agents.filter((x) => x.followAgentId === 's1');
    expect(subs.map((x) => x.followIndex).sort()).toEqual([0, 1]);
    expect(subs.every((x) => x.cityKey === parent.cityKey && x.departmentId === parent.departmentId)).toBe(true);
    expect(subs.every((x) => x.color !== parent.color && x.color.length === 7)).toBe(true);
    expect(new Set(subs.map((x) => x.color)).size).toBe(1); // same shade for all followers of one agent
  });

  it('a subagent whose parent is gone stands at its own department', () => {
    const w = buildWorld(live, 10);
    const o = w.agents.find((x) => x.agentId === 'orphan')!;
    expect(o.followAgentId).toBeNull();
    expect(o.departmentId).toBe('qa');
  });

  it('city activity rises with working agents and recent tool calls', () => {
    const quiet = buildWorld(stateWith({ projects: { a: project('a', 1) } }), 10).cities[0]!.activity;
    const busy = buildWorld(live, 10).cities[0]!.activity;
    expect(quiet).toBe(0);
    expect(busy).toBeGreaterThan(0.3);
    expect(busy).toBeLessThanOrEqual(1);
  });

  it('dresses agents by wing and makes the main HQ agent the larger lead', () => {
    const w = buildWorld(stateWith({
      projects: { a: project('a', 1) },
      sessions: { s1: session('s1', 'a'), s2: session('s2', 'a'), s3: session('s3', 'a') },
      agents: { s1: agent('s1', 's1', 'working', 'hq'), s2: agent('s2', 's2', 'working', 'characters'), s3: agent('s3', 's3', 'idle', 'ui') },
    }), 10);
    const by = (id: string) => w.agents.find((x) => x.agentId === id)!;
    expect([by('s1').outfit, by('s1').scale]).toEqual(['lead', 1.25]);
    expect([by('s2').outfit, by('s2').scale]).toEqual(['art', 1]);
    expect(by('s3').outfit).toBe('tech'); // keeps its wing's clothing while resting at the fountain
    expect(outfitFor('hq', false)).toBe('tech');
    expect(outfitFor(null, true)).toBe('tech');
  });

  it("keeps the HQ lead in the Director's office, also when idle, and sends other HQ work to the lobby", () => {
    const w = buildWorld(stateWith({
      projects: { a: project('a', 1) },
      sessions: { s1: session('s1', 'a'), s2: session('s2', 'a') },
      agents: {
        s1: agent('s1', 's1', 'idle', 'hq'),
        s2: { ...agent('sub', 's2', 'working', 'hq'), agentId: 'sub', isMain: false, parentAgentId: null },
      },
    }), 10);
    const layout = w.cities[0]!.layout;
    const office = departmentPosition(layout, 'hq');
    const lobby = hqLobbyPosition(layout);
    const lead = w.agents.find((x) => x.agentId === 's1')!;
    expect(lead.outfit).toBe('lead');
    expect(Math.hypot(lead.x - office.x, lead.z - office.z)).toBeLessThan(1.2);
    const helper = w.agents.find((x) => x.agentId === 'sub')!;
    expect(helper.departmentId).toBe('hq');
    expect(Math.hypot(helper.x - lobby.x, helper.z - lobby.z)).toBeLessThan(0.7);
    expect(w.cities[0]!.buildings.find((b) => b.departmentId === 'hq')!.status).toBe('active');
  });

  it('agents carry their stand cell for path finding and face their team table', () => {
    const w = buildWorld(live, 10);
    const a = w.agents.find((x) => x.agentId === 's1')!;
    const ui = departmentPosition(w.cities[0]!.layout, 'ui');
    expect(a.cell).toEqual(worldToCell(a.x, a.z));
    expect([a.faceX, a.faceZ]).toEqual([ui.x, ui.z]);
    expect(Math.hypot(a.x - ui.x, a.z - ui.z)).toBeLessThan(1.2);
  });
});
