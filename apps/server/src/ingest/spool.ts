import { readdirSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { IngestEventSchema, type IngestEvent } from '@asm/shared/schema';

export interface DrainResult {
  ingested: number;
  rejected: number;
}

/**
 * Moves the spool aside atomically, then ingests it. Emitters that append concurrently either
 * land in the moved file (before the rename) or create a fresh spool (after it).
 * Leftover `.draining` files from a crash are processed too. Duplicates are ignored downstream
 * because event ids are primary keys.
 */
export function drainSpool(spoolPath: string, ingest: (ev: IngestEvent) => void, now = Date.now()): DrainResult {
  const dir = dirname(spoolPath);
  const stem = basename(spoolPath, '.jsonl');
  const result: DrainResult = { ingested: 0, rejected: 0 };
  try {
    renameSync(spoolPath, join(dir, `${stem}.draining-${now}.jsonl`));
  } catch {
    // no spool, or locked by a writer right now: try again next time
  }
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.startsWith(`${stem}.draining-`) && f.endsWith('.jsonl')).sort();
  } catch {
    return result;
  }
  for (const f of files) {
    const path = join(dir, f);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const parsed = IngestEventSchema.safeParse(JSON.parse(line));
        if (parsed.success) {
          ingest(parsed.data);
          result.ingested += 1;
        } else {
          result.rejected += 1;
        }
      } catch {
        result.rejected += 1;
      }
    }
    try {
      unlinkSync(path);
    } catch {
      // will be retried; duplicates are harmless
    }
  }
  return result;
}
