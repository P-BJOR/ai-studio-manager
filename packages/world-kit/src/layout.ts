import type { DepartmentId, RoomLayout } from '@asm/shared';
import { mulberry32 } from './rng.ts';

/**
 * Studio campus layout (ADR-027, ADR-028). Every project is one horseshoe-shaped studio on its own
 * island, with the same floor plan (ADR-021, amended): the headquarters at the base of the horseshoe
 * (north, −z), the art and content wing on the west arm, the tech and presentation wing on the east
 * arm, and a park with a fountain in the courtyard outside the main door, where agents without a
 * task gather. The plan is a square grid of 1×1 cells; walls run on cell edges and doors are marked cells.
 */

/** Edge length of one floor cell in world units. */
export const TILE_SIZE = 1;
/** Height of the building floor slab top; agents stand on it. */
export const FLOOR_HEIGHT = 0.12;
/** Height of the park lawn and paths (island ground level is 0). */
export const PARK_HEIGHT = 0.01;

/**
 * Blueprint of a project studio, north at the top. One character per cell:
 *   HQ rooms: `c` conference, `m` meeting, `d` Director's office (Main Chat), `p` project management,
 *   `s` planning and strategy · `a` admin desks in the lobby
 *   `.` lobby and arm corridors · `_` main door (opens to the park)
 *   `=` end doors at the tips of both arms (open to the island only; the side towards the courtyard is
 *   facade), so agents in the far rooms step out and round the corner into the park
 *   `,` courtyard park (outdoors) · `*` fountain (not walkable)
 *   west arm, art and content: `w` asset review (warehouse), `k` characters (and NPC), `n` mobs
 *   (enemies), `o` props, `b` buildings, `e` environment
 *   east arm, design, tech and presentation: `l` design studio (world and lore), `g` programming,
 *   `u` UI, `v` VFX, `i` animation studio, `q` testing laboratory (QA)
 * An upper-case letter is a door cell of that room: it opens to the neighbouring open area.
 */
/** Zone letters of the west and east arm rooms, top to bottom (the classic blueprint's letters). */
const WEST_LETTERS = 'wknobe';
const EAST_LETTERS = 'lguviq';

/** The fixed top of every studio: headquarters, the lobby and the main door (rows 0-4). */
const BLUEPRINT_TOP: readonly string[] = [
  'ccccmmmdddddpppssss',
  'ccccmmmdddddpppssss',
  'ccCcmMmddDddpPpsSss',
  'aaaa...........aaaa',
  'aaaa....___....aaaa',
];

/** Rows of arm per room (every room is three cells tall). */
const ROOM_ROWS = 3;
/** A studio is never shorter than this many rooms per arm, so the fountain plaza fits. */
const MIN_ARM_ROOMS = 2;

/**
 * Blueprint of a studio with `west` rooms on the west arm and `east` rooms on the east arm (0-6 each).
 * The building shrinks with fewer rooms and never grows past six per arm; the full building (6 + 6) is
 * the classic blueprint.
 */
export function studioBlueprint(west: number, east: number): string[] {
  const w = Math.max(0, Math.min(6, Math.floor(west)));
  const e = Math.max(0, Math.min(6, Math.floor(east)));
  const rooms = Math.max(MIN_ARM_ROOMS, w, e);
  const rows = rooms * ROOM_ROWS;
  const out = [...BLUEPRINT_TOP];
  const fountainRow = Math.floor((rows - 2) / 2); // centre row of the plaza, relative to the first arm row
  for (let r = 0; r < rows; r++) {
    const side = (count: number, letters: string, isWest: boolean) => {
      const k = Math.floor(r / ROOM_ROWS);
      if (k >= count) return { part: '    ', corridor: ' ' };
      const L = letters[k]!;
      const mid = r % ROOM_ROWS === 1;
      const last = r === count * ROOM_ROWS - 1;
      const part = isWest ? (mid ? L + L + L + L.toUpperCase() : L.repeat(4)) : mid ? L.toUpperCase() + L + L + L : L.repeat(4);
      return { part, corridor: last ? '=' : '.' };
    };
    const a = side(w, WEST_LETTERS, true);
    const b = side(e, EAST_LETTERS, false);
    let park = ',,,,,,,,,';
    if (r === fountainRow - 1 || r === fountainRow + 1) park = ',,,,*,,,,';
    else if (r === fountainRow) park = ',,,***,,,';
    out.push(`${a.part}${a.corridor}${park}${b.corridor}${b.part}`);
  }
  return out;
}

export const STUDIO_BLUEPRINT: readonly string[] = studioBlueprint(6, 6);

/** Reception pavilion for sessions outside any registered project (the "unassigned district"). */
export const RECEPTION_BLUEPRINT: readonly string[] = ['.......', '.......', '..~~~..', '.......', '..___..'];

/** Classic zone → department map (the twelve game rooms). */
const DEPARTMENT_ZONES: Readonly<Record<string, DepartmentId>> = {
  g: 'gameplay',
  e: 'environment',
  b: 'buildings',
  o: 'props',
  k: 'characters',
  n: 'enemies',
  i: 'animations',
  l: 'lore',
  v: 'vfx',
  u: 'ui',
  q: 'qa',
  w: 'warehouse',
};

/** Rooms of the headquarters wing; all of them belong to the `hq` department. */
export const HQ_ROOMS: Readonly<Record<string, string>> = {
  d: 'director',
  c: 'conference',
  m: 'meeting',
  p: 'project-management',
  s: 'planning',
  a: 'admin',
};

/** The HQ room that stands for the department: the Director's office, where the Main Chat lives. */
const HQ_MAIN_ZONE = 'd';

export type TileKind = 'room' | 'hall' | 'lounge' | 'lobby' | 'gallery' | 'park';

export interface CityTile {
  /** Global grid cell (integers; the cell centre is at x = i, z = j). */
  i: number;
  j: number;
  x: number;
  z: number;
  kind: TileKind;
  /** Lower-case blueprint zone letter. */
  zone: string;
  departmentId: DepartmentId | null;
  door: boolean;
  /** False under furniture (hall workstations, team tables); walkers route around it. */
  walkable: boolean;
  /** Floor height of the cell top (world units). */
  height: number;
  /** 0..1 seeded variation for decoration. */
  variant: number;
}

export interface Room {
  zone: string;
  /** `hq` rooms carry their HQ room name (director, conference, ...); department rooms their department id. */
  name: string;
  departmentId: DepartmentId;
  x: number;
  z: number;
  /** Interior bounds (cell edges). */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Centre of the door cell and the direction the door opens to (unit vector). */
  door: { x: number; z: number; dx: number; dz: number };
}

export interface WallSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  /** Outer facade (true) or interior glass partition (false). */
  exterior: boolean;
}

export interface CityLayout {
  key: string;
  kind: 'project' | 'district';
  centerX: number;
  centerZ: number;
  /** Footprint in cells. */
  width: number;
  depth: number;
  /** Half-diagonal of the footprint; used for camera framing and ground effects. */
  radius: number;
  tiles: CityTile[];
  rooms: Room[];
  walls: WallSegment[];
  lounge: { x: number; z: number };
  /** Ring radius on which idle agents gather around the fountain (or the reception table). */
  gatherRadius: number;
  /** Main entrance (the door to the park; the south facade of the reception). */
  entrance: { x: number; z: number };
  /** Seeded facade style (0..3); cosmetic only. */
  style: number;
}

const OPEN_ZONES = new Set(['.', '~', '_', 'a']);
/** Zones that form one open area without walls between them. */
function groupOf(zone: string): string {
  if (zone === '.' || zone === '~' || zone === '_' || zone === '=' || zone === '#' || zone === 'a') return 'hall';
  if (zone === ',' || zone === '*') return 'park';
  return zone;
}

function tileKind(zone: string): TileKind {
  if (zone === '.' || zone === '#') return 'hall';
  if (zone === ',' || zone === '*') return 'park';
  if (zone === '~') return 'lounge';
  if (zone === '_' || zone === '=') return 'lobby';
  if (zone === 'a') return 'gallery';
  return 'room';
}

/** Zone letters of a layout's rooms → their slot ids. */
function zoneMap(layout: RoomLayout | null | undefined): Readonly<Record<string, DepartmentId>> {
  if (!layout) return DEPARTMENT_ZONES;
  const out: Record<string, DepartmentId> = {};
  layout.west.forEach((r, k) => (out[WEST_LETTERS[k]!] = r.id));
  layout.east.forEach((r, k) => (out[EAST_LETTERS[k]!] = r.id));
  return out;
}

function departmentOfZone(zone: string, zones: Readonly<Record<string, DepartmentId>>): DepartmentId | null {
  if (zone in HQ_ROOMS) return 'hq';
  return zones[zone] ?? null;
}

export const cellKey = (i: number, j: number): string => `${i},${j}`;

/** Grid cell containing a world point. */
export function worldToCell(x: number, z: number): { i: number; j: number } {
  return { i: Math.round(x / TILE_SIZE) + 0, j: Math.round(z / TILE_SIZE) + 0 };
}

/** True when a wall stands on the edge between two orthogonally adjacent cells. */
export function wallBetween(a: CityTile, b: CityTile): boolean {
  if (groupOf(a.zone) === groupOf(b.zone)) return false;
  // The main door and the end doors join the building and the park.
  // An end door opens only along the arm (south), never sideways into the courtyard.
  const door = (z: string) => z === '_' || (z === '=' && a.i === b.i);
  if ((door(a.zone) && groupOf(b.zone) === 'park') || (door(b.zone) && groupOf(a.zone) === 'park')) return false;
  if (a.door && OPEN_ZONES.has(b.zone)) return false;
  if (b.door && OPEN_ZONES.has(a.zone)) return false;
  return true;
}

/** True when a walker may step between two orthogonally adjacent cells: no wall, no furniture. */
export function canStep(a: CityTile, b: CityTile): boolean {
  return a.walkable && b.walkable && !wallBetween(a, b);
}

/** Blueprint footprint (cells) of a project studio and of the reception pavilion. */
export const STUDIO_SIZE = { width: STUDIO_BLUEPRINT[0]!.length, depth: STUDIO_BLUEPRINT.length } as const;
export const RECEPTION_SIZE = { width: RECEPTION_BLUEPRINT[0]!.length, depth: RECEPTION_BLUEPRINT.length } as const;

/** Land around a studio building on its island (cells): west/east, north, south. */
export const ISLAND_MARGIN = { side: 3, north: 3, south: 4 } as const;
/** Open water between two islands, in cells. */
export const WATER_GAP = 6;
const COLUMNS = 3;

/** Island under a building: centre and half extents (world units). */
export function islandRect(layout: CityLayout): { x: number; z: number; hw: number; hd: number } {
  const hw = layout.width / 2;
  const hd = layout.depth / 2;
  if (layout.kind === 'district') return { x: layout.centerX, z: layout.centerZ + 0.5, hw: hw + 2.5, hd: hd + 3 };
  const north = layout.centerZ - hd - ISLAND_MARGIN.north;
  const south = layout.centerZ + hd + ISLAND_MARGIN.south;
  return { x: layout.centerX, z: (north + south) / 2, hw: hw + ISLAND_MARGIN.side, hd: (south - north) / 2 };
}

/**
 * Campus plan: one island per project studio, in rows of three around x = 0 with water between them,
 * first project at the top; the reception island lies south of the last row.
 * All centres are integers, so cell centres stay on the integer grid.
 */
export function campusCenters(projectCount: number): { projects: { x: number; z: number }[]; reception: { x: number; z: number } } {
  const dx = STUDIO_SIZE.width + 2 * ISLAND_MARGIN.side + WATER_GAP;
  const dz = STUDIO_SIZE.depth + ISLAND_MARGIN.north + ISLAND_MARGIN.south + WATER_GAP;
  const projects: { x: number; z: number }[] = [];
  for (let n = 0; n < projectCount; n++) {
    const row = Math.floor(n / COLUMNS);
    const inRow = Math.min(COLUMNS, projectCount - row * COLUMNS);
    const col = n % COLUMNS;
    projects.push({ x: Math.round((col - (inRow - 1) / 2) * dx), z: row * dz });
  }
  const rows = Math.max(1, Math.ceil(projectCount / COLUMNS));
  const reception = { x: 0, z: projectCount === 0 ? 0 : (rows - 1) * dz + Math.ceil(STUDIO_SIZE.depth / 2) + ISLAND_MARGIN.south + WATER_GAP + 6 };
  return { projects, reception };
}

export function buildCityLayout(key: string, center: { x: number; z: number }, seed: number, kind: 'project' | 'district' = 'project', roomLayout: RoomLayout | null = null): CityLayout {
  const rand = mulberry32(seed);
  const zones = zoneMap(roomLayout);
  const plan = kind === 'project' ? (roomLayout ? studioBlueprint(roomLayout.west.length, roomLayout.east.length) : STUDIO_BLUEPRINT) : RECEPTION_BLUEPRINT;
  const depth = plan.length;
  const width = plan[0]!.length;
  const i0 = Math.round(center.x) - Math.floor(width / 2);
  const j0 = Math.round(center.z) - Math.floor(depth / 2);

  const tiles: CityTile[] = [];
  const byKey = new Map<string, CityTile>();
  plan.forEach((row, rj) => {
    [...row].forEach((ch, ri) => {
      if (ch === ' ') return;
      const zone = ch.toLowerCase();
      const i = i0 + ri;
      const j = j0 + rj;
      const t: CityTile = {
        i,
        j,
        x: i * TILE_SIZE,
        z: j * TILE_SIZE,
        kind: tileKind(zone),
        zone,
        departmentId: kind === 'project' ? departmentOfZone(zone, zones) : null,
        door: ch !== zone,
        walkable: zone !== '#' && zone !== '*',
        height: zone === ',' || zone === '*' ? PARK_HEIGHT : FLOOR_HEIGHT,
        variant: rand(),
      };
      tiles.push(t);
      byKey.set(cellKey(i, j), t);
    });
  });

  // Outdoor doorstep: one park cell in front of each end door and one beside it, towards the courtyard,
  // so walkers can leave by the door and turn into the park. Outside the building footprint.
  for (const t of tiles.filter((c) => c.zone === '=')) {
    const inward = byKey.has(cellKey(t.i + 1, t.j)) && byKey.get(cellKey(t.i + 1, t.j))!.zone === ',' ? 1 : -1;
    for (const i of [t.i, t.i + inward]) {
      if (byKey.has(cellKey(i, t.j + 1))) continue;
      const step: CityTile = { i, j: t.j + 1, x: i * TILE_SIZE, z: (t.j + 1) * TILE_SIZE, kind: 'park', zone: ',', departmentId: null, door: false, walkable: true, height: PARK_HEIGHT, variant: 0 };
      tiles.push(step);
      byKey.set(cellKey(step.i, step.j), step);
    }
  }

  // Walls on every cell edge a walker cannot cross; facade on every edge to the outside except the lobby front.
  const walls: WallSegment[] = [];
  const h = TILE_SIZE / 2;
  for (const t of tiles) {
    const sides = [
      { di: 1, dj: 0, x1: t.x + h, z1: t.z - h, x2: t.x + h, z2: t.z + h },
      { di: 0, dj: 1, x1: t.x - h, z1: t.z + h, x2: t.x + h, z2: t.z + h },
      { di: -1, dj: 0, x1: t.x - h, z1: t.z - h, x2: t.x - h, z2: t.z + h },
      { di: 0, dj: -1, x1: t.x - h, z1: t.z - h, x2: t.x + h, z2: t.z - h },
    ];
    for (const s of sides) {
      const n = byKey.get(cellKey(t.i + s.di, t.j + s.dj));
      if (!n) {
        if (t.kind === 'park') continue; // the courtyard opens to the island
        if ((t.zone === '_' || t.zone === '=') && s.dj === 1) continue; // reception entrance, arm end doors
        walls.push({ x1: s.x1, z1: s.z1, x2: s.x2, z2: s.z2, exterior: true });
      } else if ((s.di === 1 || s.dj === 1) && wallBetween(t, n)) {
        walls.push({ x1: s.x1, z1: s.z1, x2: s.x2, z2: s.z2, exterior: t.kind === 'park' || n.kind === 'park' });
      }
    }
  }

  const rooms: Room[] = [];
  if (kind === 'project') {
    const zones = new Map<string, CityTile[]>();
    for (const t of tiles) {
      if (t.departmentId === null || t.zone === 'a') continue;
      const list = zones.get(t.zone) ?? [];
      list.push(t);
      zones.set(t.zone, list);
    }
    for (const [zone, cells] of zones) {
      const doorCell = cells.find((c) => c.door) ?? cells[0]!;
      const out = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].find(([di, dj]) => {
        const n = byKey.get(cellKey(doorCell.i + di!, doorCell.j + dj!));
        return n !== undefined && OPEN_ZONES.has(n.zone);
      }) ?? [0, 1];
      const xs = cells.map((c) => c.x);
      const zs = cells.map((c) => c.z);
      const minX = Math.min(...xs) - h;
      const maxX = Math.max(...xs) + h;
      const minZ = Math.min(...zs) - h;
      const maxZ = Math.max(...zs) + h;
      rooms.push({
        zone,
        name: HQ_ROOMS[zone] ?? cells[0]!.departmentId!,
        departmentId: cells[0]!.departmentId!,
        x: (minX + maxX) / 2,
        z: (minZ + maxZ) / 2,
        minX,
        maxX,
        minZ,
        maxZ,
        door: { x: doorCell.x, z: doorCell.z, dx: out[0]!, dz: out[1]! },
      });
    }
    rooms.sort((a, b) => a.zone.localeCompare(b.zone));
    // The team table stands in the middle of every room.
    for (const r of rooms) {
      for (const t of tiles) if (t.zone === r.zone && Math.abs(t.x - r.x) < 0.6 && Math.abs(t.z - r.z) < 0.6) t.walkable = false;
    }
  }

  const fountain = tiles.filter((t) => t.zone === '*');
  const loungeCells = fountain.length > 0 ? fountain : tiles.filter((t) => t.zone === '~');
  const lounge = {
    x: loungeCells.reduce((s, t) => s + t.x, 0) / Math.max(1, loungeCells.length),
    z: loungeCells.reduce((s, t) => s + t.z, 0) / Math.max(1, loungeCells.length),
  };
  const lobby = tiles.filter((t) => t.zone === '_');
  const entrance = lobby.length > 0 ? { x: lobby.reduce((s, t) => s + t.x, 0) / lobby.length, z: Math.max(...lobby.map((t) => t.z)) + h } : { x: center.x, z: j0 + depth - h };

  return {
    key,
    kind,
    centerX: Math.round(center.x),
    centerZ: Math.round(center.z),
    width,
    depth,
    radius: Math.hypot(width, depth) / 2,
    tiles,
    rooms,
    walls,
    lounge,
    gatherRadius: fountain.length > 0 ? GATHER_RADIUS : 0.78,
    entrance,
    style: Math.floor(rand() * 4),
  };
}

/** Idle agents stand on this ring around the fountain, clear of its basin. */
export const GATHER_RADIUS = 1.9;

/** Department → blueprint zone of its main room (for tests and docs). */
export function departmentZone(id: DepartmentId): string {
  if (id === 'hq') return HQ_MAIN_ZONE;
  return Object.entries(DEPARTMENT_ZONES).find(([, d]) => d === id)![0];
}

/** The main room of a department in a city (HQ: the Director's office). */
export function departmentRoom(layout: CityLayout, id: DepartmentId): Room | undefined {
  if (id === 'hq') return layout.rooms.find((r) => r.zone === HQ_MAIN_ZONE);
  return layout.rooms.find((r) => r.departmentId === id);
}

/**
 * Offsets (x, z) for `count` agents around the team table in the middle of a room (or the lounge).
 * Stable for a given count so agents do not jump around when others arrive.
 */
export function agentSlotOffsets(count: number, ringRadius = 0.78): { x: number; z: number }[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(count, 3);
    const r = ringRadius + Math.floor(i / 8) * 0.3;
    return { x: Math.cos(angle) * r, z: Math.sin(angle) * r };
  });
}

/** World position of a department (the centre of its main room) in a city. */
export function departmentPosition(layout: CityLayout, id: DepartmentId): { x: number; z: number; y: number } {
  const room = departmentRoom(layout, id);
  if (room) return { x: room.x, z: room.z, y: FLOOR_HEIGHT };
  return { x: layout.lounge.x, z: layout.lounge.z, y: FLOOR_HEIGHT };
}

/** Where agents without a task gather: the fountain in the courtyard park (or the reception lounge). */
export function loungePosition(layout: CityLayout): { x: number; z: number; y: number } {
  const park = layout.tiles.some((t) => t.zone === '*');
  return { x: layout.lounge.x, z: layout.lounge.z, y: park ? PARK_HEIGHT : FLOOR_HEIGHT };
}

/** Ring radius for agents doing general HQ work in the lobby (two cells deep). */
export const HQ_LOBBY_RADIUS = 0.62;

/**
 * Where agents do general headquarters work (planning, documents, unclassified tools): the HQ lobby
 * between the HQ rooms and the main door, so the Director's office stays the lead's (ADR-032).
 */
export function hqLobbyPosition(layout: CityLayout): { x: number; z: number; y: number } {
  const door = layout.tiles.filter((t) => t.zone === '_');
  if (layout.kind !== 'project' || door.length === 0) return loungePosition(layout);
  const x = door.reduce((s, t) => s + t.x, 0) / door.length;
  const z = door.reduce((s, t) => s + t.z, 0) / door.length - 0.5;
  return { x, z, y: FLOOR_HEIGHT };
}

/**
 * Base colour per city, assigned by stable city order (creation time). Hues are spread apart and
 * avoid amber/red, which are reserved for "blocked" and "error". The unassigned district is neutral.
 */
export const CITY_PALETTE = ['#38bdf8', '#e879f9', '#4ade80', '#fb923c', '#818cf8', '#f472b6', '#2dd4bf', '#a3e635'] as const;
export const DISTRICT_COLOR = '#64748b';

export function cityColor(index: number): string {
  const n = CITY_PALETTE.length;
  return CITY_PALETTE[((index % n) + n) % n]!;
}
