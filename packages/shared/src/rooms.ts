import { DEPARTMENTS, departmentById, type DepartmentId } from './departments.ts';

/**
 * Room layout of a studio (ADR-038). The studio is a horseshoe: headquarters in the middle, up to six
 * rooms on the west arm and up to six on the east arm. Each room shows one folder of the project; the
 * `id` is only an internal slot (it keeps agents, tasks and inventory keyed as before), the label and
 * the folder are what the user sees. `null` as a project's layout means the classic twelve game rooms.
 */
export const MAX_ROOMS_PER_ARM = 6;
export const MAX_ROOMS = MAX_ROOMS_PER_ARM * 2;

/** Slots in the order the classic building has them, top to bottom of each arm. */
export const WEST_SLOTS: readonly DepartmentId[] = ['warehouse', 'characters', 'enemies', 'props', 'buildings', 'environment'];
export const EAST_SLOTS: readonly DepartmentId[] = ['lore', 'gameplay', 'ui', 'vfx', 'animations', 'qa'];
export const ROOM_SLOT_IDS: readonly DepartmentId[] = [...WEST_SLOTS, ...EAST_SLOTS];

export interface RoomEntry {
  /** Internal slot id (one of the twelve non-HQ department ids), unique in a layout. */
  id: DepartmentId;
  /** Name shown on the room. */
  label: string;
  /** Project folder this room shows (relative, forward slashes), or null for none. */
  folder: string | null;
}

export interface RoomLayout {
  west: RoomEntry[];
  east: RoomEntry[];
}

/** The classic game studio: twelve rooms named after game departments, no folders. */
export function classicLayout(): RoomLayout {
  const entry = (id: DepartmentId): RoomEntry => ({ id, label: departmentById(id)!.name, folder: null });
  return { west: WEST_SLOTS.map(entry), east: EAST_SLOTS.map(entry) };
}

export function layoutRooms(layout: RoomLayout): RoomEntry[] {
  return [...layout.west, ...layout.east];
}

/** Slot ids not used by a layout, in classic order. */
export function freeSlots(layout: RoomLayout): DepartmentId[] {
  const used = new Set(layoutRooms(layout).map((r) => r.id));
  return ROOM_SLOT_IDS.filter((id) => !used.has(id));
}

/** True when the department id has a room in the studio (HQ always has one). */
export function hasRoom(layout: RoomLayout | null | undefined, id: DepartmentId): boolean {
  return id === 'hq' || !layout || layoutRooms(layout).some((r) => r.id === id);
}

/** Display name of a department or room in a studio: the room label, or the classic department name. */
export function roomLabel(layout: RoomLayout | null | undefined, id: DepartmentId): string {
  const room = layout ? layoutRooms(layout).find((r) => r.id === id) : undefined;
  return room?.label ?? departmentById(id)?.name ?? id;
}

/** Department ids shown for a studio: HQ first, then its rooms in building order (west arm, then east arm). */
export function visibleDepartments(layout: RoomLayout | null | undefined): DepartmentId[] {
  if (!layout) return DEPARTMENTS.map((d) => d.id);
  return ['hq', ...layoutRooms(layout).map((r) => r.id)];
}

/** Rooms whose slot sits on the west arm (art-wing clothing in the 3D view). */
export function westIds(layout: RoomLayout | null | undefined): ReadonlySet<DepartmentId> {
  return new Set(layout ? layout.west.map((r) => r.id) : WEST_SLOTS);
}
