import { BoxGeometry, ConeGeometry, ExtrudeGeometry, LatheGeometry, Shape, Vector2 } from 'three';
import type { DepartmentId } from '@asm/shared';
import { FLOOR_HEIGHT, islandRect, PARK_HEIGHT, type CityLayout, type Room, type WallSegment } from '@asm/world-kit';
import type { CityModel } from '../model.ts';
import { PartBuilder, type PartKind, type ScreenSpec, type TreeSpec } from './builder.ts';
import type { CampusKit } from './campusKit.ts';
import { CAMPUS, DEPARTMENT_ACCENT, FACADE_STYLES, mix, roomFloor } from './palette.ts';

/**
 * Procedural studio campus (ADR-027): every project studio, the reception pavilion and the campus
 * grounds are built from primitives into one builder, so the whole campus costs three draw calls.
 * Pure geometry: statuses, screens and selection are driven at runtime by `RoomStatus`.
 */

export interface CrateSlot {
  cityKey: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface RoomRef {
  cityKey: string;
  departmentId: DepartmentId;
  /** True for the department's main room (HQ: the Director's office). */
  main: boolean;
  room: Room;
}

export interface CampusBuild {
  geometry: Record<PartKind, ReturnType<PartBuilder['build']>[PartKind]>;
  screens: ScreenSpec[];
  rooms: RoomRef[];
  /** Hall screens per city index (screen.room = -1 - cityIndex). */
  cityKeys: string[];
  /** Island tops (the grounds material is drawn on them). */
  islands: Island[];
  /** Status-lit parts of the Blender room centrepieces, with the vertex range of every room. */
  roomNeon: { geometry: ReturnType<PartBuilder['build']>['solid']; ranges: { room: number; start: number; count: number }[] };
  /** Cherry trees to draw as instances (only when the campus kit is loaded). */
  trees: TreeSpec[];
  /** Crate slots in every studio's Asset Review room (V0.4 live inventory). */
  crates: CrateSlot[];
}

const F = FLOOR_HEIGHT;

/** Studios whose fountain carries a statue, for the build in progress. */
let STATUE_CITIES: ReadonlySet<string> = new Set();

/** The Blender campus kit for the build in progress (buildCampus is synchronous). */
let KIT: CampusKit | null = null;
/** Builder for the status-lit centrepiece parts, and their vertex ranges per room. */
let NEON: PartBuilder | null = null;
let NEON_RANGES: { room: number; start: number; count: number }[] = [];
let NEON_VERTS = 0;
/** Crate slots on the Asset Review racks, filled at runtime from the inventory. */
let CRATES: { room: number; x: number; y: number; z: number; yaw: number }[] = [];

/** Places a kit piece: `<name>_body` keeps its colours; `<name>_neon` goes to the glow layer in `neon` colour. Returns false when the kit lacks it. */
function kitPiece(b: PartBuilder, name: string, x: number, y: number, z: number, yaw: number, neon: string | null, scale = 1): boolean {
  const body = KIT?.get(`${name}_body`);
  if (!body) return false;
  b.add('solid', body, null, x, y, z, yaw, 0, 0, scale, scale, scale);
  const glow = KIT?.get(`${name}_neon`);
  if (glow && neon) b.add('glow', glow, neon, x, y, z, yaw, 0, 0, scale, scale, scale);
  return true;
}

/** Places a room centrepiece; its neon part is status-lit by RoomStatus. */
function centrepiece(fr: RoomFrame, id: DepartmentId): boolean {
  const body = KIT?.get(`room_${id}_body`);
  if (!body || !NEON) return false;
  const { x, z } = fr.room;
  fr.b.add('solid', body, null, x, F, z, fr.yaw);
  const neon = KIT?.get(`room_${id}_neon`);
  if (neon) {
    const count = NEON.add('solid', neon, '#ffffff', x, F, z, fr.yaw);
    NEON_RANGES.push({ room: fr.roomIndex, start: NEON_VERTS, count });
    NEON_VERTS += count;
  }
  return true;
}
const WALL_H = 0.42;
const FACADE_H = 0.58;

/** Local frame of a room: u runs across the room (along the back wall), v towards the door. */
class RoomFrame {
  readonly fx: number;
  readonly fz: number;
  readonly rx: number;
  readonly rz: number;
  /** Half extents along u (across) and v (towards the door). */
  readonly hu: number;
  readonly hv: number;
  readonly yaw: number;
  /** Door offset along u. */
  readonly doorU: number;

  readonly b: PartBuilder;
  readonly room: Room;
  readonly roomIndex: number;

  constructor(b: PartBuilder, room: Room, roomIndex: number) {
    this.b = b;
    this.room = room;
    this.roomIndex = roomIndex;
    this.fx = room.door.dx;
    this.fz = room.door.dz;
    this.rx = -this.fz;
    this.rz = this.fx;
    const w = (room.maxX - room.minX) / 2;
    const d = (room.maxZ - room.minZ) / 2;
    this.hv = this.fx !== 0 ? w : d;
    this.hu = this.fx !== 0 ? d : w;
    this.yaw = Math.atan2(this.fx, this.fz);
    this.doorU = (room.door.x - room.x) * this.rx + (room.door.z - room.z) * this.rz;
  }

  at(u: number, v: number): { x: number; z: number } {
    return { x: this.room.x + u * this.rx + v * this.fx, z: this.room.z + u * this.rz + v * this.fz };
  }

  /** v of an object of depth `depth` standing against the back wall. */
  back(depth: number): number {
    return -this.hv + depth / 2 + 0.07;
  }

  box(kind: PartKind, color: string, w: number, h: number, d: number, u: number, v: number, y = F, yaw = 0): void {
    const p = this.at(u, v);
    this.b.box(kind, color, w, h, d, p.x, y, p.z, this.yaw + yaw);
  }

  cyl(kind: PartKind, color: string, r1: number, r2: number, h: number, u: number, v: number, y = F, seg = 12): void {
    const p = this.at(u, v);
    this.b.cyl(kind, color, r1, r2, h, p.x, y, p.z, seg);
  }

  blob(color: string, r: number, u: number, v: number, y: number, sy = 1): void {
    const p = this.at(u, v);
    this.b.blob('solid', color, r, p.x, y, p.z, sy);
  }

  /** Screen facing the room (towards the door) unless `yaw` turns it. */
  screen(u: number, v: number, y: number, w: number, h: number, kind: ScreenSpec['kind'] = 'monitor', yaw = 0, room = this.roomIndex): void {
    const p = this.at(u, v);
    this.b.screen({ x: p.x, y, z: p.z, w, h, yaw: this.yaw + yaw, room, kind });
  }

  /** Wall-mounted screen on the back wall. */
  wallScreen(u: number, w: number, h: number, y = 0.3, kind: ScreenSpec['kind'] = 'monitor'): void {
    const v = -this.hv + 0.05;
    this.box('solid', CAMPUS.bezel, w + 0.04, h + 0.04, 0.025, u, v - 0.005, y - h / 2 - 0.02);
    this.screen(u, v + 0.012, y, w, h, kind);
  }

  plant(u: number, v: number, scale = 1): void {
    this.cyl('solid', CAMPUS.pot, 0.07 * scale, 0.055 * scale, 0.1 * scale, u, v);
    this.blob(CAMPUS.leaf, 0.12 * scale, u, v, F + 0.2 * scale, 1.3);
    this.blob(CAMPUS.leafDark, 0.08 * scale, u + 0.04, v - 0.03, F + 0.3 * scale);
  }

  chair(u: number, v: number, yaw: number, color: string = CAMPUS.graphite): void {
    this.cyl('solid', CAMPUS.steel, 0.012, 0.012, 0.13, u, v, F, 6);
    this.box('solid', color, 0.15, 0.03, 0.15, u, v, F + 0.13, yaw);
    const back = this.at(u, v);
    const bx = back.x - Math.sin(this.yaw + yaw) * 0.07;
    const bz = back.z - Math.cos(this.yaw + yaw) * 0.07;
    this.b.box('solid', color, 0.15, 0.14, 0.025, bx, F + 0.16, bz, this.yaw + yaw);
  }
}

/** Standing team table in the middle of a room: agents gather around it; monitors face outwards. */
function teamTable(fr: RoomFrame, accent: string, radius = 0.34, sx = 1): void {
  const { x, z } = fr.room;
  fr.b.cyl('solid', CAMPUS.graphite, 0.18, 0.2, 0.02, x, F, z, 16, sx, 1);
  fr.b.cyl('solid', CAMPUS.graphite, 0.05, 0.05, 0.26, x, F, z, 8);
  fr.b.cyl('solid', CAMPUS.white, radius, radius, 0.03, x, F + 0.26, z, 24, sx, 1);
  fr.b.cyl('glow', mix(accent, '#ffffff', 0.35), radius + 0.004, radius + 0.004, 0.008, x, F + 0.272, z, 24, sx, 1);
  for (let k = 0; k < 3; k++) {
    const a = fr.yaw + Math.PI + (k * 2 * Math.PI) / 3;
    const r = 0.15;
    const mx = x + Math.sin(a) * r * sx;
    const mz = z + Math.cos(a) * r;
    fr.b.box('solid', CAMPUS.bezel, 0.22, 0.14, 0.02, mx, F + 0.31, mz, a);
    fr.b.box('solid', CAMPUS.graphite, 0.03, 0.03, 0.03, mx - Math.sin(a) * 0.02, F + 0.29, mz - Math.cos(a) * 0.02, a);
    fr.b.screen({ x: mx + Math.sin(a) * 0.012, y: F + 0.38, z: mz + Math.cos(a) * 0.012, w: 0.2, h: 0.12, yaw: a, room: fr.roomIndex, kind: 'monitor' });
  }
}

/** Signature props per department, along the back wall and in the corners. */
function departmentProps(fr: RoomFrame, id: DepartmentId): void {
  const accent = DEPARTMENT_ACCENT[id];
  const light = mix(accent, '#ffffff', 0.55);
  const hu = fr.hu;
  const cornerU = fr.doorU > 0 ? -(hu - 0.28) : hu - 0.28;
  const frontV = fr.hv - 0.3;
  switch (id) {
    case 'gameplay': {
      for (const u of [-hu + 0.28, -hu + 0.64]) {
        fr.box('solid', CAMPUS.graphite, 0.32, 0.62, 0.3, u, fr.back(0.3));
        for (let k = 0; k < 4; k++) fr.box('glow', k % 2 ? '#7ee2a8' : light, 0.24, 0.012, 0.005, u, fr.back(0.3) + 0.152, F + 0.12 + k * 0.12);
      }
      fr.box('solid', CAMPUS.white, 1.0, 0.42, 0.03, 0.55, -fr.hv + 0.04, F + 0.14);
      for (let k = 0; k < 4; k++) fr.box('solid', k % 2 ? accent : CAMPUS.graphite, 0.5 - k * 0.08, 0.018, 0.01, 0.42 + k * 0.03, -fr.hv + 0.06, F + 0.45 - k * 0.07);
      fr.plant(cornerU, frontV);
      break;
    }
    case 'environment': {
      const v = fr.back(0.55);
      fr.box('solid', CAMPUS.wood, 1.4, 0.22, 0.55, 0, v);
      fr.box('solid', '#7aa85a', 1.3, 0.04, 0.48, 0, v, F + 0.22);
      fr.blob('#5f8f45', 0.16, -0.35, v, F + 0.28, 0.6);
      fr.blob('#8c7a5a', 0.2, 0.15, v - 0.05, F + 0.3, 0.8);
      fr.blob('#5f8f45', 0.12, 0.45, v + 0.08, F + 0.27, 0.6);
      fr.box('solid', '#4f9bd6', 0.35, 0.01, 0.2, -0.05, v + 0.12, F + 0.26);
      fr.plant(-hu + 0.25, fr.back(0.3), 1.4);
      fr.plant(hu - 0.25, fr.back(0.3), 1.4);
      fr.plant(cornerU, frontV);
      break;
    }
    case 'buildings': {
      const v = fr.back(0.3);
      for (const [k, u] of [-0.7, 0, 0.7].entries()) {
        fr.box('solid', CAMPUS.white, 0.32, 0.24, 0.3, u, v);
        fr.box('solid', k === 1 ? CAMPUS.steel : CAMPUS.offWhite, 0.14, 0.18 + k * 0.08, 0.14, u - 0.04, v, F + 0.24);
        fr.box('solid', CAMPUS.offWhite, 0.1, 0.1, 0.1, u + 0.08, v + 0.05, F + 0.24);
        fr.box('glass', CAMPUS.glass, 0.12, 0.06, 0.12, u - 0.04, v, F + 0.42 + k * 0.08);
      }
      fr.box('solid', CAMPUS.white, 0.5, 0.025, 0.36, cornerU, frontV - 0.1, F + 0.26, 0.2);
      fr.cyl('solid', CAMPUS.steel, 0.015, 0.015, 0.26, cornerU, frontV - 0.1, F, 6);
      break;
    }
    case 'props': {
      const v = fr.back(0.32);
      fr.box('solid', CAMPUS.steel, 1.5, 0.02, 0.32, 0, v, F + 0.56);
      for (const u of [-0.74, 0.74]) fr.box('solid', CAMPUS.steel, 0.03, 0.58, 0.32, u, v);
      const crates = [accent, CAMPUS.wood, light, '#6b8fb5', CAMPUS.darkWood, accent];
      for (let shelf = 0; shelf < 3; shelf++) {
        fr.box('solid', CAMPUS.offWhite, 1.46, 0.02, 0.3, 0, v, F + 0.04 + shelf * 0.18);
        for (let k = 0; k < 4; k++) {
          const c = crates[(shelf * 4 + k) % crates.length]!;
          if (k === 2 && shelf === 1) fr.cyl('solid', c, 0.06, 0.06, 0.12, -0.55 + k * 0.36, v, F + 0.06 + shelf * 0.18, 8);
          else fr.box('solid', c, 0.18, 0.1 + ((k + shelf) % 2) * 0.03, 0.18, -0.55 + k * 0.36, v, F + 0.06 + shelf * 0.18);
        }
      }
      fr.box('solid', CAMPUS.wood, 0.5, 0.25, 0.3, cornerU, frontV - 0.1);
      fr.cyl('solid', CAMPUS.graphite, 0.08, 0.08, 0.02, cornerU, frontV - 0.1, F + 0.25, 16);
      fr.blob(accent, 0.06, cornerU, frontV - 0.1, F + 0.33);
      break;
    }
    case 'characters': {
      const v = fr.back(0.3);
      for (const [k, u] of [-0.75, -0.25, 0.25, 0.75].entries()) {
        const c = k === 3 ? CAMPUS.offWhite : k % 2 ? light : accent;
        fr.cyl('solid', CAMPUS.graphite, 0.11, 0.12, 0.05, u, v, F, 16);
        fr.cyl('solid', c, 0.045, 0.06, 0.24, u, v, F + 0.05, 10);
        fr.blob(c, 0.055, u, v, F + 0.36);
        if (k === 3) fr.box('solid', CAMPUS.steel, 0.24, 0.015, 0.015, u, v, F + 0.25); // NPC rig on a T-pose stand
      }
      fr.box('solid', CAMPUS.white, 0.03, 0.34, 0.9, -hu + 0.04, 0.2, F + 0.12, 0);
      break;
    }
    case 'enemies': {
      const v = fr.back(0.36);
      for (const u of [-0.55, 0.55]) {
        fr.box('solid', CAMPUS.graphite, 0.38, 0.2, 0.36, u, v);
        fr.blob(accent, 0.09, u, v, F + 0.32, 1.2);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          const p = fr.at(u + Math.cos(a) * 0.07, v + Math.sin(a) * 0.07);
          fr.b.add('solid', new ConeGeometry(0.025, 0.12, 5), CAMPUS.graphite, p.x, F + 0.36, p.z, a, 0, 0.9);
        }
        fr.box('glass', CAMPUS.glass, 0.34, 0.3, 0.32, u, v, F + 0.2);
      }
      fr.wallScreen(0, 0.5, 0.26, F + 0.42);
      fr.plant(cornerU, frontV);
      break;
    }
    case 'animations': {
      const v = fr.back(0.5);
      fr.box('solid', CAMPUS.graphite, 1.6, 0.01, 0.62, 0, v + 0.04);
      for (let k = 0; k < 6; k++) fr.box('glow', light, 0.012, 0.004, 0.6, -0.75 + k * 0.3, v + 0.04, F + 0.012);
      fr.cyl('solid', CAMPUS.offWhite, 0.04, 0.05, 0.22, 0, v + 0.04, F + 0.01, 8);
      fr.blob(CAMPUS.offWhite, 0.05, 0, v + 0.04, F + 0.29);
      for (const u of [-hu + 0.25, hu - 0.25]) {
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2;
          fr.box('solid', CAMPUS.graphite, 0.012, 0.36, 0.012, u + Math.cos(a) * 0.06, v + Math.sin(a) * 0.06 + 0.2, F, 0);
        }
        fr.box('solid', CAMPUS.bezel, 0.12, 0.08, 0.14, u, v + 0.2, F + 0.36);
      }
      fr.wallScreen(0.45, 0.6, 0.3, F + 0.4);
      break;
    }
    case 'vfx': {
      fr.wallScreen(0, Math.min(1.9, hu * 2 - 0.5), 0.4, F + 0.32);
      fr.box('solid', CAMPUS.graphite, 0.32, 0.5, 0.3, -hu + 0.26, frontV - 0.15);
      fr.box('glow', light, 0.012, 0.4, 0.26, -hu + 0.26 + 0.165, frontV - 0.15, F + 0.05);
      fr.box('solid', CAMPUS.fabric, 0.3, 0.1, 0.3, cornerU * 0.9, fr.back(0.3) + 0.45);
      break;
    }
    case 'ui': {
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) fr.wallScreen(-0.75 + col * 0.5, 0.36, 0.2, F + 0.22 + row * 0.24);
      }
      fr.box('solid', CAMPUS.white, 0.03, 0.36, 0.7, hu - 0.04, 0.1, F + 0.1, 0);
      fr.plant(cornerU, frontV);
      break;
    }
    case 'qa': {
      const v = fr.back(0.4);
      fr.box('solid', CAMPUS.white, 1.8, 0.24, 0.4, 0, v);
      for (const u of [-0.6, 0, 0.6]) {
        fr.box('solid', CAMPUS.graphite, 0.22, 0.05, 0.14, u, v + 0.08, F + 0.24);
        fr.box('solid', CAMPUS.bezel, 0.3, 0.2, 0.02, u, v - 0.1, F + 0.26);
        fr.screen(u, v - 0.088, F + 0.36, 0.27, 0.17);
      }
      fr.box('solid', CAMPUS.white, 0.03, 0.34, 0.8, -hu + 0.04, 0.1, F + 0.12, 0);
      for (let k = 0; k < 6; k++) fr.box('solid', k % 3 === 0 ? '#e57373' : k % 3 === 1 ? '#f2d16b' : '#9ccc65', 0.012, 0.06, 0.06, -hu + 0.06, -0.15 + (k % 3) * 0.17, F + 0.22 + Math.floor(k / 3) * 0.12, 0);
      break;
    }
    case 'lore': {
      const v = fr.back(0.3);
      for (const [k, u] of [-0.55, 0.15].entries()) {
        for (const s of [-1, 1]) fr.box('solid', CAMPUS.wood, 0.02, 0.5, 0.02, u + s * 0.12, v + 0.18, F, 0);
        fr.box('solid', CAMPUS.wood, 0.02, 0.5, 0.02, u, v + 0.05, F, 0);
        fr.box('solid', k ? light : accent, 0.36, 0.26, 0.02, u, v + 0.17, F + 0.22, 0);
        fr.box('solid', k ? '#4f86c6' : '#7cb87a', 0.2, 0.1, 0.022, u - 0.04, v + 0.17, F + 0.28, 0);
      }
      const boardV = -fr.hv + 0.04;
      fr.box('solid', CAMPUS.white, 0.6, 0.36, 0.02, 0.75, boardV, F + 0.16);
      for (let k = 0; k < 6; k++) fr.box('solid', [accent, '#4f86c6', '#7cb87a', light, '#c2569f', CAMPUS.steel][k]!, 0.14, 0.1, 0.01, 0.58 + (k % 3) * 0.17, boardV + 0.015, F + 0.2 + Math.floor(k / 3) * 0.14);
      fr.box('solid', CAMPUS.wood, 0.5, 0.56, 0.22, cornerU, frontV - 0.05);
      for (let k = 0; k < 3; k++) fr.box('solid', [accent, CAMPUS.graphite, light][k]!, 0.44, 0.12, 0.18, cornerU, frontV - 0.05, F + 0.05 + k * 0.17);
      break;
    }
    case 'warehouse': {
      fr.wallScreen(0, 1.1, 0.42, F + 0.33);
      fr.cyl('solid', CAMPUS.graphite, 0.18, 0.2, 0.06, 0, fr.back(0.4) + 0.3, F, 20);
      fr.blob(accent, 0.1, 0, fr.back(0.4) + 0.3, F + 0.16, 1.2);
      // Storage racks; their crates are drawn live from the project inventory (InventoryCrates).
      for (const u of [-hu + 0.25, hu - 0.25]) {
        fr.box('solid', CAMPUS.steel, 0.4, 0.02, 0.36, u, frontV - 0.15, F + 0.5);
        // open rack (corner posts only), so the crates stay visible from every side
        for (const s of [-1, 1]) for (const t of [-1, 1]) fr.box('solid', CAMPUS.graphite, 0.02, 0.5, 0.02, u + s * 0.2, frontV - 0.15 + t * 0.16, F);
        for (let k = 0; k < 3; k++) {
          fr.box('solid', CAMPUS.steel, 0.4, 0.012, 0.34, u, frontV - 0.15, F + k * 0.16);
          for (const du of [-0.09, 0.09]) {
            const p = fr.at(u + du, frontV - 0.15);
            CRATES.push({ room: fr.roomIndex, x: p.x, y: F + 0.012 + k * 0.16, z: p.z, yaw: fr.yaw });
          }
        }
      }
      break;
    }
    case 'hq':
      break;
  }
}

/** HQ rooms: the Director's office (Main Chat) is the executive heart of the studio. */
function hqRoom(fr: RoomFrame, cityColor: string): void {
  const accent = mix(cityColor, '#334155', 0.35);
  switch (fr.room.name) {
    case 'director': {
      fr.box('solid', mix(cityColor, '#2b2f36', 0.6), 2.8, 0.006, 1.7, 0, 0.05, F + 0.004);
      if (!centrepiece(fr, 'hq')) teamTable(fr, cityColor, 0.4, 1.45);
      // The crown: a floating ring over the executive heart of the studio.
      kitPiece(fr.b, 'arch_crown', fr.room.x, F, fr.room.z, 0, cityColor);
      fr.wallScreen(0, 2.4, 0.5, F + 0.34, 'main');
      fr.box('glow', cityColor, 2.5, 0.015, 0.01, 0, -fr.hv + 0.07, F + 0.06);
      fr.box('solid', CAMPUS.darkWood, 0.7, 0.26, 0.34, -fr.hu + 0.55, fr.hv - 0.4);
      fr.box('solid', CAMPUS.bezel, 0.26, 0.16, 0.02, -fr.hu + 0.55, fr.hv - 0.5, F + 0.27);
      fr.chair(-fr.hu + 0.55, fr.hv - 0.2, Math.PI, CAMPUS.darkWood);
      fr.plant(fr.hu - 0.25, -fr.hv + 0.28, 1.4);
      fr.plant(fr.hu - 0.25, fr.hv - 0.25, 1.1);
      break;
    }
    case 'conference': {
      fr.box('solid', CAMPUS.white, 2.3, 0.25, 0.7, 0, -0.1);
      fr.box('glow', mix(cityColor, '#ffffff', 0.4), 2.2, 0.006, 0.02, 0, -0.1, F + 0.25);
      for (let k = 0; k < 5; k++) {
        fr.chair(-0.9 + k * 0.45, -0.6, 0, CAMPUS.fabric);
        fr.chair(-0.9 + k * 0.45, 0.4, Math.PI, CAMPUS.fabric);
      }
      fr.wallScreen(0, 1.2, 0.38, F + 0.36, 'board');
      break;
    }
    case 'meeting': {
      fr.cyl('solid', CAMPUS.wood, 0.32, 0.32, 0.03, 0, -0.1, F + 0.24, 20);
      fr.cyl('solid', CAMPUS.graphite, 0.04, 0.04, 0.24, 0, -0.1, F, 8);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        fr.chair(Math.sin(a) * 0.5, -0.1 + Math.cos(a) * 0.5, a + Math.PI, accent);
      }
      fr.plant(fr.hu - 0.25, -fr.hv + 0.25);
      break;
    }
    case 'project-management': {
      const v = -fr.hv + 0.04;
      fr.box('solid', CAMPUS.white, 1.9, 0.42, 0.02, 0, v, F + 0.12);
      const cards = ['#93c5fd', '#c4b5fd', '#86efac', '#d1d5db'];
      for (let col = 0; col < 4; col++) {
        for (let k = 0; k < 4 - (col % 3); k++) fr.box('solid', cards[col]!, 0.3, 0.06, 0.01, -0.69 + col * 0.46, v + 0.015, F + 0.44 - k * 0.09);
      }
      fr.box('solid', CAMPUS.white, 0.9, 0.25, 0.45, 0, 0.25);
      fr.box('solid', CAMPUS.bezel, 0.26, 0.16, 0.02, 0, 0.15, F + 0.26);
      fr.screen(0, 0.162, F + 0.34, 0.23, 0.13);
      fr.chair(0, 0.6, Math.PI);
      break;
    }
    case 'planning': {
      fr.box('solid', CAMPUS.white, 1.5, 0.24, 0.85, 0, 0.1);
      fr.box('solid', '#9cc1a0', 1.4, 0.02, 0.75, 0, 0.1, F + 0.24);
      for (let k = 0; k < 7; k++) fr.box('solid', [cityColor, '#4f86c6', CAMPUS.graphite][k % 3]!, 0.08, 0.06 + (k % 2) * 0.05, 0.08, -0.55 + k * 0.18, 0.1 + ((k * 37) % 5) * 0.08 - 0.16, F + 0.26);
      fr.wallScreen(0, 1.4, 0.36, F + 0.34, 'board');
      break;
    }
  }
}

function walls(b: PartBuilder, list: WallSegment[], layout: CityLayout, facade: string, cityColor: string): void {
  const top = layout.centerZ - Math.floor(layout.depth / 2) - 0.5;
  const left = layout.centerX - Math.floor(layout.width / 2) - 0.5;
  const right = left + layout.width;
  // Slim white fins every other cell on the outer facades: a light, futuristic rhythm (Blender kit).
  if (layout.kind === 'project' && KIT?.has('arch_fin_body')) {
    for (const w of list) {
      if (!w.exterior) continue;
      const north = Math.abs(w.z1 - top) < 0.01 && Math.abs(w.z2 - top) < 0.01;
      const west = Math.abs(w.x1 - left) < 0.01 && Math.abs(w.x2 - left) < 0.01;
      const east = Math.abs(w.x1 - right) < 0.01 && Math.abs(w.x2 - right) < 0.01;
      if (!north && !west && !east) continue;
      const along = north ? w.x1 : w.z1;
      if (Math.round(along - (north ? left : top)) % 2 !== 0) continue;
      const yaw = north ? Math.PI : west ? -Math.PI / 2 : Math.PI / 2;
      kitPiece(b, 'arch_fin', w.x1, F, w.z1, yaw, null);
    }
  }
  const trim = mix(cityColor, CAMPUS.graphite, 0.15);
  for (const w of list) {
    if (w.exterior) {
      const north = layout.kind === 'project' && Math.abs(w.z1 - top) < 0.01 && Math.abs(w.z2 - top) < 0.01;
      b.beam('solid', facade, w.x1, w.z1, w.x2, w.z2, F, 0.08, 0.12);
      if (north) {
        b.beam('solid', facade, w.x1, w.z1, w.x2, w.z2, F + 0.08, FACADE_H + 0.12, 0.12);
      } else {
        b.beam('glass', CAMPUS.glass, w.x1, w.z1, w.x2, w.z2, F + 0.08, FACADE_H - 0.08, 0.02);
        b.box('solid', CAMPUS.graphite, 0.05, FACADE_H - 0.08, 0.05, w.x1, F + 0.08, w.z1);
      }
      b.beam('solid', trim, w.x1, w.z1, w.x2, w.z2, F + FACADE_H + (north ? 0.12 : 0), 0.05, 0.13);
    } else {
      b.beam('solid', CAMPUS.graphite, w.x1, w.z1, w.x2, w.z2, F, 0.03, 0.05);
      b.beam('glass', CAMPUS.glass, w.x1, w.z1, w.x2, w.z2, F + 0.03, WALL_H - 0.06, 0.015);
      b.beam('solid', CAMPUS.graphite, w.x1, w.z1, w.x2, w.z2, F + WALL_H - 0.03, 0.03, 0.05);
      b.box('solid', CAMPUS.graphite, 0.045, WALL_H, 0.045, w.x1, F, w.z1);
      b.box('solid', CAMPUS.graphite, 0.045, WALL_H, 0.045, w.x2, F, w.z2);
    }
  }
}

/** Floors, slab, corners and entrance of a building. */
function shell(b: PartBuilder, layout: CityLayout, facade: string, cityColor: string, roomFloorOf: (zone: string) => string | null): void {
  const minX = layout.centerX - Math.floor(layout.width / 2) - 0.5;
  const minZ = layout.centerZ - Math.floor(layout.depth / 2) - 0.5;
  const maxX = minX + layout.width;
  const maxZ = minZ + layout.depth;
  for (const t of layout.tiles) {
    if (t.kind === 'park') continue; // the courtyard is outdoors
    b.box('solid', CAMPUS.slab, 1.0, F - 0.006, 1.0, t.x, 0, t.z);
    const c = roomFloorOf(t.zone);
    const tone = (t.variant - 0.5) * 0.04;
    const floor = c ?? (t.zone === 'a' ? CAMPUS.galleryFloor : t.zone === '_' || t.zone === '=' ? CAMPUS.lobbyFloor : t.zone === '~' ? mix(CAMPUS.carpet, cityColor, 0.25) : CAMPUS.hallFloor);
    b.box('solid', mix(floor, tone > 0 ? '#ffffff' : '#000000', Math.abs(tone)), 0.995, 0.006, 0.995, t.x, F - 0.006, t.z);
  }
  // Corner pilasters frame the building like a modern campus block.
  for (const [x, z] of [
    [minX, minZ],
    [maxX, minZ],
    [minX, maxZ],
    [maxX, maxZ],
  ] as const) {
    b.box('solid', facade, 0.28, FACADE_H + 0.3, 0.28, x, F - 0.02, z);
    b.box('solid', cityColor, 0.29, 0.04, 0.29, x, F + FACADE_H + 0.2, z);
  }
  // End doors at the tips of the arms: a door frame in the facade with the studio colour on the lintel,
  // under a ribbed glass pod.
  for (const t of layout.tiles.filter((c) => c.zone === '=')) {
    const z = t.z + 0.5;
    kitPiece(b, 'arch_pod', t.x, 0, z, 0, cityColor);
    for (const dx of [-0.47, 0.47]) b.box('solid', facade, 0.08, FACADE_H + 0.06, 0.16, t.x + dx, F, z);
    b.box('solid', facade, 1.02, 0.1, 0.18, t.x, F + FACADE_H - 0.04, z);
    b.box('glow', cityColor, 0.9, 0.02, 0.01, t.x, F + FACADE_H - 0.08, z + 0.095);
    b.box('solid', '#4a4f57', 0.9, 0.01, 0.5, t.x, 0.012, z + 0.3);
  }
  // Entrance canopy with the studio colour on its edge, and a sign totem.
  const lobby = layout.tiles.filter((t) => t.zone === '_');
  if (lobby.length > 0) {
    const lx0 = Math.min(...lobby.map((t) => t.x)) - 0.5;
    const lx1 = Math.max(...lobby.map((t) => t.x)) + 0.5;
    const ez = layout.entrance.z;
    if (!kitPiece(b, 'arch_canopy', (lx0 + lx1) / 2, 0, ez, 0, cityColor)) {
      b.box('solid', facade, lx1 - lx0 + 0.8, 0.06, 1.5, (lx0 + lx1) / 2, F + 0.82, ez + 0.45);
      b.box('glow', cityColor, lx1 - lx0 + 0.82, 0.02, 0.02, (lx0 + lx1) / 2, F + 0.84, ez + 1.2);
      for (const x of [lx0 - 0.3, lx1 + 0.3]) b.cyl('solid', CAMPUS.graphite, 0.035, 0.035, 0.82, x, F, ez + 1.1, 8);
    }
    b.box('solid', facade, 0.16, 0.9, 0.5, lx1 + 1.4, 0, ez + 1.4);
    b.box('glow', cityColor, 0.17, 0.5, 0.06, lx1 + 1.4, 0.3, ez + 1.15);
    b.box('solid', '#4a4f57', lx1 - lx0, 0.01, 0.6, (lx0 + lx1) / 2, 0.012, ez + 0.35);
  }
}

/** Lobby at the base of the horseshoe: task boards on the HQ glass and admin desks in the corners. */
function lobbyFurniture(b: PartBuilder, layout: CityLayout, cityIndex: number): void {
  const hallScreen = -1 - cityIndex;
  const top = layout.centerZ - Math.floor(layout.depth / 2) - 0.5;
  const hqFront = top + 3; // the HQ rooms are three cells deep
  for (const dx of [-5, 5]) {
    const x = layout.centerX + dx;
    b.box('solid', CAMPUS.bezel, 1.5, 0.4, 0.025, x, F + 0.08, hqFront + 0.04);
    b.screen({ x, y: F + 0.28, z: hqFront + 0.056, w: 1.44, h: 0.34, yaw: 0, room: hallScreen, kind: 'board' });
  }
  const admin = layout.tiles.filter((t) => t.zone === 'a');
  if (admin.length === 0) return;
  const xs = admin.map((t) => t.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  for (const x of [minX + 0.6, minX + 2.4, maxX - 2.4, maxX - 0.6]) {
    b.box('solid', CAMPUS.white, 0.7, 0.24, 0.32, x, F, hqFront + 0.3);
    b.box('solid', CAMPUS.bezel, 0.24, 0.15, 0.02, x, F + 0.24, hqFront + 0.22);
    b.box('solid', CAMPUS.graphite, 0.15, 0.13, 0.15, x, F, hqFront + 0.72);
  }
  for (const x of [minX - 0.1, maxX + 0.1]) {
    const fr = new RoomFrame(b, { zone: 'a', name: 'admin', departmentId: 'hq', x, z: hqFront + 1.6, minX: x - 0.5, maxX: x + 0.5, minZ: hqFront + 1.1, maxZ: hqFront + 2.1, door: { x, z: hqFront + 1.6, dx: 0, dz: 1 } }, -1);
    fr.plant(0, 0, 1.3);
  }
}

/**
 * The courtyard park outside the main door: a fountain on a round plaza, benches, lamps, flower beds
 * and trees, with paths from the door to the fountain and on to the open end of the horseshoe.
 */
function parkFurniture(b: PartBuilder, layout: CityLayout, cityColor: string): void {
  const statue = STATUE_CITIES.has(layout.key);
  // The courtyard itself, without the doorsteps outside the end doors.
  const park = layout.tiles.filter((t) => t.kind === 'park' && t.z < layout.centerZ + layout.depth / 2 - 0.5);
  if (park.length === 0) return;
  const P = PARK_HEIGHT;
  const { x: fx, z: fz } = layout.lounge;
  const minX = Math.min(...park.map((t) => t.x)) - 0.5;
  const maxX = Math.max(...park.map((t) => t.x)) + 0.5;
  const maxZ = Math.max(...park.map((t) => t.z)) + 0.5;
  const door = layout.entrance.z;
  const island = islandRect(layout);
  const islandSouth = island.z + island.hd;
  // Paths and plaza.
  b.box('solid', CAMPUS.gravel, 1.4, 0.01, fz - 2.4 - door, fx, 0, (door + fz - 2.4) / 2);
  b.box('solid', CAMPUS.gravel, 1.4, 0.01, islandSouth - 0.6 - (fz + 2.4), fx, 0, (fz + 2.4 + islandSouth - 0.6) / 2);
  b.cyl('solid', CAMPUS.plaza, 2.7, 2.7, 0.012, fx, 0, fz, 40);
  b.cyl('solid', mix(CAMPUS.plaza, '#000000', 0.12), 2.75, 2.75, 0.008, fx, 0, fz, 40);
  // Fountain: stone basin, water, two tiers and a slim jet.
  const rim = [new Vector2(1.34, 0), new Vector2(1.3, 0.22), new Vector2(1.14, 0.22), new Vector2(1.12, 0.1)];
  b.add('solid', new LatheGeometry(rim, 40), CAMPUS.stone, fx, P, fz);
  b.cyl('solid', CAMPUS.water, 1.13, 1.13, 0.16, fx, P, fz, 40);
  b.cyl('solid', CAMPUS.stone, 0.2, 0.26, 0.38, fx, P, fz, 16);
  b.cyl('solid', CAMPUS.stone, 0.55, 0.42, 0.06, fx, P + 0.38, fz, 24);
  b.cyl('solid', CAMPUS.water, 0.5, 0.5, 0.012, fx, P + 0.43, fz, 24);
  if (!statue) {
    // The jet; a statue of the main character takes its place when the project has one (ADR-039).
    b.cyl('solid', CAMPUS.stone, 0.1, 0.14, 0.22, fx, P + 0.42, fz, 12);
    b.cyl('glow', '#d4eef8', 0.035, 0.05, 0.32, fx, P + 0.62, fz, 8);
    b.blob('glow', '#e6f6fc', 0.07, fx, P + 0.95, fz, 0.7);
  }
  // Benches facing the fountain, clear of the two paths.
  for (const deg of [0, 35, 145, 180, 215, 325]) {
    const a = (deg * Math.PI) / 180;
    const bx = fx + Math.cos(a) * 3.15;
    const bz = fz + Math.sin(a) * 3.15;
    const yaw = Math.atan2(fx - bx, fz - bz);
    b.box('solid', CAMPUS.wood, 0.75, 0.04, 0.24, bx, P + 0.13, bz, yaw);
    b.add('solid', new BoxGeometry(0.75, 0.16, 0.04), CAMPUS.wood, bx - Math.sin(yaw) * 0.12, P + 0.26, bz - Math.cos(yaw) * 0.12, yaw);
    for (const s of [-1, 1]) b.box('solid', CAMPUS.graphite, 0.04, 0.13, 0.22, bx + Math.cos(yaw) * s * 0.3, P, bz - Math.sin(yaw) * s * 0.3, yaw);
  }
  // Lamp posts around the plaza.
  for (const deg of [70, 110, 250, 290]) {
    const a = (deg * Math.PI) / 180;
    const lx = fx + Math.cos(a) * 2.9;
    const lz = fz + Math.sin(a) * 2.9;
    if (!kitPiece(b, 'arch_lamp', lx, P, lz, Math.atan2(-(fz - lz), fx - lx), '#fff4d6')) {
      b.cyl('solid', CAMPUS.graphite, 0.025, 0.035, 0.9, lx, P, lz, 8);
      b.box('glow', '#fff4d6', 0.12, 0.05, 0.12, lx, P + 0.9, lz);
    }
  }
  // Flower beds and trees along the arms, a hedge of colour in the studio's accent.
  const beds = [CAMPUS.flowerA, CAMPUS.flowerB, mix(cityColor, '#ffffff', 0.3)];
  for (const [k, z] of [layout.entrance.z + 2, fz - 4.5, fz + 4.5, maxZ - 2].entries()) {
    for (const x of [minX + 0.7, maxX - 0.7]) {
      if (k % 3 === 0) {
        tree(b, x, z, k);
      } else {
        b.box('solid', CAMPUS.stone, 0.7, 0.12, 1.8, x, P, z);
        b.box('solid', '#5a4636', 0.6, 0.02, 1.7, x, P + 0.12, z);
        for (let f = 0; f < 5; f++) b.blob('solid', beds[(f + k) % beds.length]!, 0.13, x + ((f % 2) - 0.5) * 0.25, P + 0.2, z - 0.7 + f * 0.35, 0.7);
      }
    }
  }
  for (const z of [fz - 7, fz + 7.5]) {
    for (const x of [fx - 2.6, fx + 2.6]) tree(b, x, z, Math.round(z + x));
  }
}

function tree(b: PartBuilder, x: number, z: number, k: number, y = 0): void {
  if (b.instancedTrees) {
    const r = Math.abs(Math.sin(k * 12.9898 + x * 78.233) * 43758.5453) % 1;
    b.trees.push({ x, y, z, variant: Math.abs(k) % 2, scale: 0.85 + r * 0.35, yaw: r * Math.PI * 2 });
    return;
  }
  const h = 0.55 + (Math.abs(k) % 3) * 0.12;
  b.cyl('solid', CAMPUS.trunk, 0.05, 0.07, h, x, y, z, 6);
  b.blob('solid', k % 2 ? CAMPUS.leaf : CAMPUS.leafDark, 0.42, x, y + h + 0.25, z, 1.1);
  b.blob('solid', k % 2 ? CAMPUS.leafDark : CAMPUS.leaf, 0.28, x + 0.1, y + h + 0.6, z - 0.05);
}

function buildStudio(b: PartBuilder, city: CityModel, cityIndex: number, rooms: RoomRef[]): void {
  const layout = city.layout;
  const facade = FACADE_STYLES[layout.style]!;
  const floorOf = new Map<string, string>();
  for (const r of layout.rooms) floorOf.set(r.zone, roomFloor(r.departmentId));
  shell(b, layout, facade, city.color, (zone) => floorOf.get(zone) ?? null);
  walls(b, layout.walls, layout, facade, city.color);
  const first = rooms.length;
  for (const r of layout.rooms) rooms.push({ cityKey: city.key, departmentId: r.departmentId, main: r.departmentId !== 'hq' || r.name === 'director', room: r });
  for (const [k, r] of layout.rooms.entries()) {
    const fr = new RoomFrame(b, r, first + k);
    if (r.departmentId === 'hq') {
      hqRoom(fr, city.color);
      continue;
    }
    if (!centrepiece(fr, r.departmentId)) teamTable(fr, DEPARTMENT_ACCENT[r.departmentId]);
    departmentProps(fr, r.departmentId);
  }
  lobbyFurniture(b, layout, cityIndex);
  parkFurniture(b, layout, city.color);
}

function buildReception(b: PartBuilder, city: CityModel): void {
  const layout = city.layout;
  shell(b, layout, FACADE_STYLES[0], city.color, () => null);
  walls(b, layout.walls, layout, FACADE_STYLES[0], city.color);
  const { x, z } = layout.lounge;
  const sofa = mix(CAMPUS.fabric, '#ffffff', 0.15);
  b.cyl('solid', CAMPUS.wood, 0.24, 0.24, 0.03, x, F + 0.1, z, 20);
  b.cyl('solid', CAMPUS.graphite, 0.04, 0.04, 0.1, x, F, z, 8);
  for (const s of [-1, 1]) {
    b.box('solid', sofa, 0.32, 0.1, 1.1, x + s * 1.3, F, z);
    b.box('solid', sofa, 0.08, 0.22, 1.1, x + s * 1.48, F, z);
  }
  const top = layout.centerZ - Math.floor(layout.depth / 2);
  b.box('solid', CAMPUS.white, 1.6, 0.3, 0.3, x, F, top + 0.05);
  b.box('glow', '#94a3b8', 1.6, 0.03, 0.005, x, F + 0.22, top + 0.205);
  for (const dx of [-2.6, 2.6]) {
    const fr = new RoomFrame(b, { zone: '.', name: 'reception', departmentId: 'hq', x: x + dx, z: top, minX: x + dx - 0.5, maxX: x + dx + 0.5, minZ: top - 0.5, maxZ: top + 0.5, door: { x: x + dx, z: top, dx: 0, dz: 1 } }, -1);
    fr.plant(0, 0, 1.3);
  }
}

export interface Island {
  x: number;
  z: number;
  hw: number;
  hd: number;
}

export interface Bridge {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

/** One island per studio and one for the reception. */
export function islandsOf(cities: CityModel[]): Island[] {
  return cities.map((c) => islandRect(c.layout));
}

/** Footbridges: between neighbouring islands in a row and a column, and from the reception to the nearest studio. */
export function bridgesOf(cities: CityModel[]): Bridge[] {
  const studios = cities.filter((c) => !c.isDistrict).map((c) => islandRect(c.layout));
  const out: Bridge[] = [];
  for (const a of studios) {
    const east = studios.filter((o) => Math.abs(o.z - a.z) < 0.5 && o.x > a.x).sort((p, q) => p.x - q.x)[0];
    if (east) out.push({ x1: a.x + a.hw - 0.6, z1: a.z - 2, x2: east.x - east.hw + 0.6, z2: a.z - 2 });
    const south = studios.filter((o) => Math.abs(o.x - a.x) < 0.5 && o.z > a.z).sort((p, q) => p.z - q.z)[0];
    if (south) out.push({ x1: a.x, z1: a.z + a.hd - 0.6, x2: a.x, z2: south.z - south.hd + 0.6 });
  }
  const reception = cities.find((c) => c.isDistrict);
  if (!reception) return out;
  const r = islandRect(reception.layout);
  const lastZ = Math.max(...studios.map((s) => s.z));
  const lastRow = studios.filter((s) => Math.abs(s.z - lastZ) < 0.5);
  if (lastRow.length > 0) {
    const near = lastRow.sort((p, q) => Math.abs(p.x - r.x) - Math.abs(q.x - r.x))[0]!;
    const x = Math.max(r.x - r.hw + 1.5, Math.min(r.x + r.hw - 1.5, near.x));
    out.push({ x1: x, z1: near.z + near.hd - 0.6, x2: x, z2: r.z - r.hd + 0.6 });
  }
  return out;
}

export interface PavedRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Paved areas on the islands: a walkway around every building (the courtyard park stays green),
 * and the landings of the footbridges.
 */
export function pavedAreas(cities: CityModel[]): PavedRect[] {
  const rects: PavedRect[] = [];
  for (const c of cities) {
    const l = c.layout;
    const x0 = l.centerX - l.width / 2;
    const x1 = l.centerX + l.width / 2;
    const z0 = l.centerZ - l.depth / 2;
    const z1 = l.centerZ + l.depth / 2;
    const w = 1.2;
    if (c.isDistrict) {
      rects.push({ minX: x0 - w, maxX: x1 + w, minZ: z0 - w, maxZ: z1 + 1.6 });
      continue;
    }
    rects.push({ minX: x0 - w, maxX: x1 + w, minZ: z0 - w, maxZ: z0 + 3 });
    rects.push({ minX: x0 - w, maxX: x0 + 0.5, minZ: z0, maxZ: z1 + w });
    rects.push({ minX: x1 - 0.5, maxX: x1 + w, minZ: z0, maxZ: z1 + w });
    rects.push({ minX: x0 - w, maxX: x0 + 5.5, minZ: z1 - 0.5, maxZ: z1 + w });
    rects.push({ minX: x1 - 5.5, maxX: x1 + w, minZ: z1 - 0.5, maxZ: z1 + w });
  }
  for (const br of bridgesOf(cities)) {
    const horizontal = Math.abs(br.z1 - br.z2) < 0.01;
    const ext = 3.2;
    if (horizontal) rects.push({ minX: Math.min(br.x1, br.x2) - ext, maxX: Math.max(br.x1, br.x2) + ext, minZ: br.z1 - 0.8, maxZ: br.z1 + 0.8 });
    else rects.push({ minX: br.x1 - 0.8, maxX: br.x1 + 0.8, minZ: Math.min(br.z1, br.z2) - ext, maxZ: Math.max(br.z1, br.z2) + ext });
  }
  return rects;
}

/** Island bodies (beach and earth), footbridges and trees. */
function buildSite(b: PartBuilder, cities: CityModel[]): void {
  for (const isl of islandsOf(cities)) {
    b.add('solid', islandBody(isl.hw + 0.7, isl.hd + 0.7, 3.2, 0.9), CAMPUS.beach, isl.x, -0.06, isl.z);
    b.add('solid', islandBody(isl.hw + 1.4, isl.hd + 1.4, 3.8, 0.5), CAMPUS.shallows, isl.x, -0.42, isl.z);
  }
  for (const br of bridgesOf(cities)) {
    const horizontal = Math.abs(br.z1 - br.z2) < 0.01;
    const len = Math.hypot(br.x2 - br.x1, br.z2 - br.z1);
    const cx = (br.x1 + br.x2) / 2;
    const cz = (br.z1 + br.z2) / 2;
    const yaw = horizontal ? 0 : Math.PI / 2;
    b.add('solid', new BoxGeometry(len, 0.08, 1.5), CAMPUS.wood, cx, 0.02, cz, yaw);
    for (const s of [-1, 1]) {
      const ox = horizontal ? 0 : s * 0.72;
      const oz = horizontal ? s * 0.72 : 0;
      b.add('solid', new BoxGeometry(len, 0.03, 0.04), CAMPUS.steel, cx + ox, 0.36, cz + oz, yaw);
      for (let k = 0; k <= Math.floor(len / 1.5); k++) {
        const t = -len / 2 + (k * len) / Math.max(1, Math.floor(len / 1.5));
        b.box('solid', CAMPUS.graphite, 0.04, 0.36, 0.04, cx + (horizontal ? t : 0) + ox, 0.03, cz + (horizontal ? 0 : t) + oz);
      }
    }
    for (const s of [-1, 1]) b.box('solid', CAMPUS.stone, horizontal ? 0.4 : 1.6, 0.8, horizontal ? 1.6 : 0.4, horizontal ? (s < 0 ? br.x1 : br.x2) : cx, -0.78, horizontal ? cz : s < 0 ? br.z1 : br.z2);
    for (const f of [0.3, 0.7]) {
      const ax = br.x1 + (br.x2 - br.x1) * f;
      const az = br.z1 + (br.z2 - br.z1) * f;
      kitPiece(b, 'arch_bridge', ax, 0.06, az, horizontal ? Math.PI / 2 : 0, '#bfe9ff');
    }
  }
  // Trees on the island margins, clear of the walkways and bridge landings.
  const rects = pavedAreas(cities);
  const paved = (x: number, z: number) => rects.some((r) => x > r.minX - 0.7 && x < r.maxX + 0.7 && z > r.minZ - 0.7 && z < r.maxZ + 0.7);
  let k = 0;
  for (const c of cities) {
    const isl = islandRect(c.layout);
    const step = 2.8;
    for (let x = isl.x - isl.hw + 1; x <= isl.x + isl.hw - 1; x += step) {
      for (const z of [isl.z - isl.hd + 1, isl.z + isl.hd - 1]) if (!paved(x, z)) tree(b, x, z, k++);
    }
    for (let z = isl.z - isl.hd + 1 + step; z <= isl.z + isl.hd - 1 - step; z += step) {
      for (const x of [isl.x - isl.hw + 1, isl.x + isl.hw - 1]) if (!paved(x, z)) tree(b, x, z, k++);
    }
  }
}

/** Rounded-rectangle shape centred on the origin (x, and −z as shape y). */
export function roundedRect(hw: number, hd: number, r: number): Shape {
  const s = new Shape();
  const rr = Math.min(r, hw, hd);
  s.moveTo(-hw + rr, -hd);
  s.lineTo(hw - rr, -hd);
  s.quadraticCurveTo(hw, -hd, hw, -hd + rr);
  s.lineTo(hw, hd - rr);
  s.quadraticCurveTo(hw, hd, hw - rr, hd);
  s.lineTo(-hw + rr, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - rr);
  s.lineTo(-hw, -hd + rr);
  s.quadraticCurveTo(-hw, -hd, -hw + rr, -hd);
  return s;
}

/** Island body: a rounded block whose top is at y = 0 (before translation), `depth` deep. */
function islandBody(hw: number, hd: number, r: number, depth: number): ExtrudeGeometry {
  const g = new ExtrudeGeometry(roundedRect(hw, hd, r), { depth, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -depth, 0);
  return g;
}

/** Builds the whole campus: studios with their parks, reception, islands and bridges. */
export function buildCampus(cities: CityModel[], kit: CampusKit | null = null, statueCities: ReadonlySet<string> = new Set()): CampusBuild {
  KIT = kit;
  STATUE_CITIES = statueCities;
  NEON = new PartBuilder();
  NEON_RANGES = [];
  NEON_VERTS = 0;
  CRATES = [];
  const b = new PartBuilder();
  b.instancedTrees = Boolean(kit?.has('tree_sakura_a_body') && kit.has('tree_sakura_b_body'));
  const rooms: RoomRef[] = [];
  const studios = cities.filter((c) => !c.isDistrict);
  studios.forEach((c, i) => buildStudio(b, c, i, rooms));
  for (const c of cities) if (c.isDistrict) buildReception(b, c);
  buildSite(b, cities);
  const roomNeon = { geometry: NEON.build().solid, ranges: NEON_RANGES };
  const crates = CRATES.map(({ room, ...p }) => ({ ...p, cityKey: rooms[room]!.cityKey }));
  KIT = null;
  NEON = null;
  return { geometry: b.build(), screens: b.screens, rooms, cityKeys: studios.map((c) => c.key), islands: islandsOf(cities), roomNeon, trees: b.trees, crates };
}
