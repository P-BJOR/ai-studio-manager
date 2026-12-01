import { realpath, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { layoutRooms, type Delta, type Project, type RoomLayout } from '@asm/shared';
import { isInside } from './projector/paths.ts';
import type { Projector } from './projector/projector.ts';
import type { Repo } from './store/repo.ts';
import { autoLayout } from './scanner/layout.ts';

/**
 * Room layouts of registered projects (ADR-038). A project without a layout (registered before this
 * version) gets one made from its folders at the first start; demo projects keep the classic rooms.
 */
export async function ensureLayouts(repo: Repo, projector: Projector): Promise<number> {
  let made = 0;
  for (const p of repo.listProjects()) {
    if (p.isDemo || p.layout) continue;
    try {
      repo.setLayout(p.id, await autoLayout(p.rootPath));
      made += 1;
    } catch {
      // folder missing or unreadable: the project keeps the classic rooms until it can be read
    }
  }
  if (made > 0) projector.reloadProjects();
  return made;
}

/** Error text when a layout links a folder that is not an existing folder inside the project; otherwise null. */
export async function checkLayoutFolders(project: Project, layout: RoomLayout): Promise<string | null> {
  let realRoot: string;
  try {
    realRoot = await realpath(project.rootPath);
  } catch {
    return 'the project folder does not exist';
  }
  for (const room of layoutRooms(layout)) {
    if (!room.folder) continue;
    try {
      const real = await realpath(resolve(project.rootPath, room.folder));
      if (!isInside(real, realRoot) || !(await stat(real)).isDirectory()) return `"${room.folder}" is not a folder inside the project`;
    } catch {
      return `"${room.folder}" does not exist in the project`;
    }
  }
  return null;
}

/** Stores a layout, makes the rules follow it, and returns the deltas to send. The caller rescans. */
export function applyLayout(repo: Repo, projector: Projector, project: Project, layout: RoomLayout): Delta[] {
  repo.setLayout(project.id, layout);
  projector.reloadProjects();
  const updated = repo.getProject(project.id)!;
  return [{ entity: 'project', op: 'upsert', data: updated }];
}
