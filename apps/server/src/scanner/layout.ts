import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_ROOMS, MAX_ROOMS_PER_ARM, type RoomEntry, type RoomLayout, ROOM_SLOT_IDS } from '@asm/shared';
import { IGNORED_DIRS, isSensitiveName } from './scanner.ts';

/**
 * Room layout from the project's own folders (ADR-038). Read-only: only folder names and a bounded
 * file count are read; nothing is opened or written. Works for any kind of project (a game, a house
 * design, a budget): the rooms are simply the project's main folders.
 */

const CANDIDATE_FILE_CAP = 3000;

function usable(name: string): boolean {
  return !name.startsWith('.') && !IGNORED_DIRS.has(name.toLowerCase()) && !isSensitiveName(name);
}

/** Immediate sub-folders worth showing as rooms or in the folder picker. */
async function subfolders(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && !e.isSymbolicLink() && usable(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/** Number of files below a folder, counting at most `CANDIDATE_FILE_CAP` (enough to rank folders). */
async function countFiles(dir: string): Promise<number> {
  let n = 0;
  const stack = [dir];
  while (stack.length > 0 && n < CANDIDATE_FILE_CAP) {
    const d = stack.pop()!;
    let entries;
    try {
      entries = await readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (usable(e.name)) stack.push(join(d, e.name));
      } else if (e.isFile() && !isSensitiveName(e.name) && !e.name.toLowerCase().endsWith('.meta')) n += 1;
    }
  }
  return n;
}

/** Folders of the project for the room picker: up to three levels, relative paths with forward slashes. */
export async function listFolders(root: string, maxDepth = 3, maxCount = 500): Promise<string[]> {
  const out: string[] = [];
  const walk = async (rel: string, depth: number): Promise<void> => {
    if (depth > maxDepth || out.length >= maxCount) return;
    for (const name of await subfolders(rel ? join(root, rel) : root)) {
      if (out.length >= maxCount) return;
      const path = rel ? `${rel}/${name}` : name;
      out.push(path);
      await walk(path, depth + 1);
    }
  };
  await walk('', 1);
  return out;
}

/**
 * Picks the folders that become rooms. Starts at the project root; while the level holds three folders
 * or fewer and one of them has at least three sub-folders (a game's `Assets`, a code base's `src`), it
 * looks one level down instead. With more than twelve candidates the twelve with the most files win.
 */
export async function autoLayout(root: string): Promise<RoomLayout> {
  let prefix = '';
  let names = await subfolders(root);
  for (let level = 0; level < 2 && names.length > 0 && names.length <= 3; level++) {
    const counted = await Promise.all(names.map(async (n) => ({ n, sub: await subfolders(join(root, prefix, n)) })));
    const best = counted.sort((a, b) => b.sub.length - a.sub.length)[0]!;
    if (best.sub.length < 3) break;
    prefix = prefix ? `${prefix}/${best.n}` : best.n;
    names = best.sub;
  }
  let chosen = names;
  if (names.length > MAX_ROOMS) {
    const ranked = await Promise.all(names.map(async (n) => ({ n, files: await countFiles(join(root, prefix, n)) })));
    const keep = new Set(ranked.sort((a, b) => b.files - a.files || a.n.localeCompare(b.n)).slice(0, MAX_ROOMS).map((r) => r.n));
    chosen = names.filter((n) => keep.has(n));
  }
  const half = Math.min(MAX_ROOMS_PER_ARM, Math.ceil(chosen.length / 2));
  const entries = chosen.map((n, i): RoomEntry => ({ id: ROOM_SLOT_IDS[i % ROOM_SLOT_IDS.length]!, label: n.slice(0, 40), folder: prefix ? `${prefix}/${n}` : n }));
  // Slots follow the building order: west arm top to bottom, then east arm.
  const west = entries.slice(0, half);
  const east = entries.slice(half, half + MAX_ROOMS_PER_ARM);
  const slots = ROOM_SLOT_IDS;
  const assign = (list: RoomEntry[], isWest: boolean): RoomEntry[] => list.map((r, k) => ({ ...r, id: slots[(isWest ? 0 : 6) + k]! }));
  return { west: assign(west, true), east: assign(east, false) };
}
