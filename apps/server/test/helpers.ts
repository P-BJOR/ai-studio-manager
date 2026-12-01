import { randomUUID } from 'node:crypto';
import type { IngestEvent } from '@asm/shared';
import { Hub } from '../src/hub.ts';
import { Projector } from '../src/projector/projector.ts';
import { openDatabase } from '../src/store/db.ts';
import { Repo } from '../src/store/repo.ts';

export function setup(dbPath = ':memory:') {
  const repo = new Repo(openDatabase(dbPath));
  const projector = new Projector(repo);
  const hub = new Hub(1);
  return { repo, projector, hub };
}

let clock = 1_800_000_000_000;
export function ev(hook: string, fields: Partial<IngestEvent> = {}): IngestEvent {
  clock += 10;
  return {
    v: 1,
    eventId: randomUUID(),
    emittedAt: clock,
    seq: clock,
    hook,
    sessionId: 'sess-A',
    cwd: 'C:\\Games\\Neon',
    ...fields,
  };
}
