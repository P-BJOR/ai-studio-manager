import { DEPARTMENTS, departmentById, layoutRooms, roomLabel, visibleDepartments, type DepartmentId, type Project, type RoomLayout } from '@asm/shared';

/** What the UI shows about a room (or department) of one studio (ADR-038). */
export interface RoomInfo {
  id: DepartmentId;
  name: string;
  short: string;
  description: string;
}

const initials = (label: string): string => label.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3).toUpperCase() || '·';

export function roomInfo(layout: RoomLayout | null | undefined, id: DepartmentId): RoomInfo {
  const classic = departmentById(id);
  const fallback = { id, name: classic?.name ?? id, short: classic?.short ?? id, description: classic?.description ?? '' };
  if (!layout || id === 'hq') return fallback;
  const room = layoutRooms(layout).find((r) => r.id === id);
  if (!room) return fallback;
  return { id, name: room.label, short: initials(room.label), description: room.folder ? `Folder: ${room.folder}` : 'No folder linked to this room.' };
}

/** The rooms of a studio in building order, headquarters first; the classic twelve for demo studios and "all". */
export function roomsOf(layout: RoomLayout | null | undefined): RoomInfo[] {
  return layout ? visibleDepartments(layout).map((id) => roomInfo(layout, id)) : DEPARTMENTS.map((d) => roomInfo(null, d.id));
}

export const layoutOf = (project: Project | undefined | null): RoomLayout | null => project?.layout ?? null;

export { roomLabel };
