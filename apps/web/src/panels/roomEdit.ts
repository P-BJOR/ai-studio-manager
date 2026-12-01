import { freeSlots, MAX_ROOMS, MAX_ROOMS_PER_ARM, type RoomEntry, type RoomLayout } from '@asm/shared';

// Pure edits of a room layout (ADR-038), used by the room editor. They never mutate their input and
// keep the limits: at most six rooms per arm and twelve in all, each slot id used once.

export type Side = 'west' | 'east';

export interface RoomRef {
  side: Side;
  index: number;
}

export const roomCount = (l: RoomLayout): number => l.west.length + l.east.length;

export const cloneLayout = (l: RoomLayout): RoomLayout => ({ west: l.west.map((r) => ({ ...r })), east: l.east.map((r) => ({ ...r })) });

/** Moves a room before `to.index` of the target arm (or to its end). A full target arm swaps places instead. */
export function moveRoom(layout: RoomLayout, from: RoomRef, to: RoomRef): RoomLayout {
  const next = cloneLayout(layout);
  const room = next[from.side][from.index];
  if (!room) return layout;
  if (from.side !== to.side && next[to.side].length >= MAX_ROOMS_PER_ARM) {
    const other = next[to.side][Math.min(to.index, next[to.side].length - 1)]!;
    const at = next[to.side].indexOf(other);
    next[to.side][at] = room;
    next[from.side][from.index] = other;
    return next;
  }
  next[from.side].splice(from.index, 1);
  let index = Math.max(0, Math.min(to.index, next[to.side].length));
  if (from.side === to.side && from.index < to.index) index = Math.max(0, Math.min(to.index - 1, next[to.side].length));
  next[to.side].splice(index, 0, room);
  return next;
}

/** Moves a room one step up or down its arm. */
export function nudgeRoom(layout: RoomLayout, at: RoomRef, delta: -1 | 1): RoomLayout {
  const target = at.index + delta;
  if (target < 0 || target >= layout[at.side].length) return layout;
  const next = cloneLayout(layout);
  [next[at.side][at.index], next[at.side][target]] = [next[at.side][target]!, next[at.side][at.index]!];
  return next;
}

/** Moves a room to the other arm (to its end; a full arm swaps with its last room). */
export function flipRoom(layout: RoomLayout, at: RoomRef): RoomLayout {
  const other: Side = at.side === 'west' ? 'east' : 'west';
  return moveRoom(layout, at, { side: other, index: layout[other].length });
}

/** Adds an empty room at the end of an arm, if there is space; `folder` links it to a project folder. */
export function addRoom(layout: RoomLayout, side: Side, label = 'New room', folder: string | null = null): RoomLayout {
  const slot = freeSlots(layout)[0];
  if (!slot || layout[side].length >= MAX_ROOMS_PER_ARM || roomCount(layout) >= MAX_ROOMS) return layout;
  const next = cloneLayout(layout);
  next[side].push({ id: slot, label, folder });
  return next;
}

export function removeRoom(layout: RoomLayout, at: RoomRef): RoomLayout {
  const next = cloneLayout(layout);
  next[at.side].splice(at.index, 1);
  return next;
}

export function updateRoom(layout: RoomLayout, at: RoomRef, patch: Partial<Pick<RoomEntry, 'label' | 'folder'>>): RoomLayout {
  const next = cloneLayout(layout);
  const room = next[at.side][at.index];
  if (room) next[at.side][at.index] = { ...room, ...patch };
  return next;
}

export const sameLayout = (a: RoomLayout | null | undefined, b: RoomLayout | null | undefined): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Top-level folders not yet linked to a room (suggestions for new rooms). */
export function unlinkedFolders(layout: RoomLayout, folders: string[]): string[] {
  const used = new Set([...layout.west, ...layout.east].map((r) => r.folder?.toLowerCase()));
  return folders.filter((f) => !used.has(f.toLowerCase()));
}
