import type { Blocker, Delegation, Task } from '@asm/shared';

/**
 * Which sound, if any, a change in the live data deserves (V1.1, ADR-039). Sounds are small and rare:
 *  - `attention`: something needs the Director (a new blocker, a failed order)
 *  - `step`: one item of a work list was completed (a small "pling")
 *  - `done`: a whole work list, or a command-center order, is finished (a longer, brighter tune)
 * Demo data never makes sound, and nothing sounds for what was already there when the app connected.
 */
export type SoundName = 'attention' | 'step' | 'done';

export interface SoundMemory {
  blockers: Set<number>;
  completed: Set<string>;
  delegations: Map<string, string>;
  /** False until the first data has been seen; changes are only announced once armed. */
  armed: boolean;
}

export const newMemory = (): SoundMemory => ({ blockers: new Set(), completed: new Set(), delegations: new Map(), armed: false });

/** A work list counts as "big" from this many items on; the finishing sound is kept for those. */
export const BIG_LIST = 3;

export interface SoundInput {
  blockers: Record<string, Blocker>;
  tasks: Record<string, Task>;
  delegations: Record<string, Delegation>;
}

const RANK: Record<SoundName, number> = { step: 1, attention: 2, done: 3 };

/** Updates the memory with what is in `s` and returns the one sound to play (the most important), or null. */
export function planSound(mem: SoundMemory, s: SoundInput): SoundName | null {
  const found: SoundName[] = [];

  for (const b of Object.values(s.blockers)) {
    if (b.closedAt !== null || mem.blockers.has(b.id)) continue;
    mem.blockers.add(b.id);
    if (mem.armed && b.provenance !== 'demo') found.push('attention');
  }

  const bySession = new Map<string, Task[]>();
  for (const t of Object.values(s.tasks)) bySession.set(t.sessionId, [...(bySession.get(t.sessionId) ?? []), t]);
  for (const t of Object.values(s.tasks)) {
    if (t.status !== 'completed' || mem.completed.has(t.id)) continue;
    mem.completed.add(t.id);
    if (!mem.armed || t.provenance === 'demo') continue;
    const list = bySession.get(t.sessionId) ?? [];
    found.push(list.length >= BIG_LIST && list.every((x) => x.status === 'completed') ? 'done' : 'step');
  }

  for (const d of Object.values(s.delegations)) {
    const before = mem.delegations.get(d.id);
    mem.delegations.set(d.id, d.status);
    if (!mem.armed || before === undefined || before === d.status) continue;
    if (d.status === 'completed') found.push('done');
    else if (d.status === 'failed') found.push('attention');
  }

  return found.sort((a, b) => RANK[b] - RANK[a])[0] ?? null;
}
