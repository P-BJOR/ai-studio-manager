import { describe, expect, it } from 'vitest';
import type { Blocker, Delegation, Task } from '@asm/shared';
import { newMemory, planSound, type SoundInput } from './plan.ts';

const blocker = (id: number, extra: Partial<Blocker> = {}): Blocker => ({ id, agentId: 'a', sessionId: 's', kind: 'permission', detail: null, openedAt: 1, closedAt: null, provenance: 'observed', ...extra });
const task = (id: string, status: Task['status'], extra: Partial<Task> = {}): Task => ({ id, sessionId: 's1', subject: id, status, createdAt: 1, completedAt: status === 'completed' ? 2 : null, provenance: 'observed', ...extra });
const deleg = (status: Delegation['status']): Delegation => ({ id: 'd1', status } as Delegation);
const input = (p: Partial<SoundInput> = {}): SoundInput => ({ blockers: {}, tasks: {}, delegations: {}, ...p });
const byId = <T extends { id: string | number }>(...items: T[]) => Object.fromEntries(items.map((i) => [i.id, i]));
const armed = () => ({ ...newMemory(), armed: true });

describe('sound planner (V1.1)', () => {
  it('is silent for everything that was there before it was armed', () => {
    const mem = newMemory();
    const state = input({ blockers: byId(blocker(1)), tasks: byId(task('t1', 'completed')), delegations: byId(deleg('running')) });
    expect(planSound(mem, state)).toBeNull();
    mem.armed = true;
    expect(planSound(mem, state)).toBeNull(); // still the same data
  });

  it('asks for attention on a new open blocker, once, and never for demo data', () => {
    const mem = armed();
    expect(planSound(mem, input({ blockers: byId(blocker(1)) }))).toBe('attention');
    expect(planSound(mem, input({ blockers: byId(blocker(1)) }))).toBeNull();
    expect(planSound(mem, input({ blockers: byId(blocker(1), blocker(2, { provenance: 'demo' }), blocker(3, { closedAt: 5 })) }))).toBeNull();
  });

  it('plings for each finished item and plays the long tune when a bigger list is complete', () => {
    const mem = armed();
    const list = (a: Task['status'], b: Task['status'], c: Task['status']) => byId(task('t1', a), task('t2', b), task('t3', c));
    expect(planSound(mem, input({ tasks: list('open', 'open', 'open') }))).toBeNull();
    expect(planSound(mem, input({ tasks: list('completed', 'open', 'open') }))).toBe('step');
    expect(planSound(mem, input({ tasks: list('completed', 'completed', 'open') }))).toBe('step');
    expect(planSound(mem, input({ tasks: list('completed', 'completed', 'completed') }))).toBe('done');
  });

  it('keeps the finishing tune for lists of three or more', () => {
    const mem = armed();
    expect(planSound(mem, input({ tasks: byId(task('a', 'completed'), task('b', 'completed')) }))).toBe('step');
  });

  it('plays the most important sound when several things happen at once', () => {
    const mem = armed();
    const sound = planSound(mem, input({ blockers: byId(blocker(1)), tasks: byId(task('x', 'completed')) }));
    expect(sound).toBe('attention');
  });

  it('announces command-center orders: done when completed, attention when failed', () => {
    const mem = armed();
    expect(planSound(mem, input({ delegations: byId(deleg('running')) }))).toBeNull();
    expect(planSound(mem, input({ delegations: byId(deleg('completed')) }))).toBe('done');
    expect(planSound(mem, input({ delegations: byId(deleg('failed')) }))).toBe('attention');
    expect(planSound(mem, input({ delegations: byId(deleg('failed')) }))).toBeNull();
  });
});
