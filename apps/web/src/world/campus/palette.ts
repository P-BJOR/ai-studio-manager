import { Color } from 'three';
import type { DepartmentId } from '@asm/shared';

/** Materials of the studio campus: modern, technological, readable from above (ADR-027). */
export const CAMPUS = {
  sky: '#cfdced',
  fog: '#d7e2ee',
  grass: '#7fae5a',
  grassDark: '#6a9a4a',
  paving: '#c3c7cc',
  pavingLine: '#aeb3ba',
  slab: '#bfc5cd',
  hallFloor: '#e6e9ed',
  hallLine: '#cfd5dc',
  lobbyFloor: '#d9dcd6',
  hqFloor: '#8d6c52',
  galleryFloor: '#a88a6f',
  graphite: '#2c323a',
  steel: '#8a939e',
  white: '#f3f5f8',
  offWhite: '#dde2e8',
  wood: '#b48659',
  darkWood: '#6e4f37',
  glass: '#9fd0f2',
  bezel: '#1c2128',
  leaf: '#4f9a4a',
  leafDark: '#3f7f3c',
  trunk: '#6b4f3a',
  pot: '#e4e6e9',
  fabric: '#5c6b7d',
  carpet: '#56606e',
  gravel: '#d9cfb6',
  plaza: '#cfcac0',
  stone: '#c8ccd1',
  water: '#7cc3df',
  sea: '#3f8db3',
  beach: '#e2d3a6',
  shallows: '#6fb7c9',
  flowerA: '#f2a7c3',
  flowerB: '#f7d774',
} as const;

/** Facade cladding per seeded studio style: concrete, dark metal, timber, white composite. */
export const FACADE_STYLES = ['#b9bec6', '#454e5a', '#a7794f', '#eceff2'] as const;

/** Department identity colour: floor tint and prop accents. Status colours stay reserved for status. */
export const DEPARTMENT_ACCENT: Record<DepartmentId, string> = {
  hq: '#334155',
  gameplay: '#3b6fd8',
  environment: '#3c9a5f',
  buildings: '#7d8ca3',
  props: '#c8734f',
  characters: '#c2569f',
  enemies: '#5e6b2d',
  animations: '#d4687a',
  lore: '#a8742f',
  vfx: '#7357e0',
  ui: '#2ea3c9',
  qa: '#2f9e8f',
  warehouse: '#8a7f6e',
};

/** Room names shown on the 3D campus signs. Department names in `@asm/shared` (and the 2D panels) are unchanged. */
export const ROOM_TITLE: Record<DepartmentId, string> = {
  hq: "Headquarters · Director's Office · Main Chat",
  gameplay: 'Programming',
  environment: 'Environment',
  buildings: 'Buildings',
  props: 'Props',
  characters: 'Characters & NPC',
  enemies: 'Mobs',
  animations: 'Animation Studio',
  lore: 'Design Studio',
  vfx: 'VFX',
  ui: 'UI',
  qa: 'Testing Laboratory',
  warehouse: 'Asset Review',
};

/** Signs for the HQ rooms that are not the department's main room. */
export const HQ_ROOM_TITLE: Record<string, string> = {
  conference: 'Conference Room',
  meeting: 'Meeting Room',
  'project-management': 'Project Management',
  planning: 'Planning & Strategy',
};

export function mix(a: string, b: string, t: number): string {
  return `#${new Color(a).lerp(new Color(b), t).getHexString()}`;
}

/** Light floor tint of a department room. */
export function roomFloor(id: DepartmentId): string {
  return id === 'hq' ? CAMPUS.hqFloor : mix('#eef0f3', DEPARTMENT_ACCENT[id], 0.2);
}
