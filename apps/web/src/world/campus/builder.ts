import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Euler, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Collects primitive parts into a few merged, vertex-coloured geometries, so a whole studio costs
 * one draw call per material: `solid` (lit, casts shadows), `glass` (transparent partitions and
 * facades) and `glow` (self-lit signage and LED trim, kept subtle).
 */
export type PartKind = 'solid' | 'glass' | 'glow';

/** A screen whose colour is driven at runtime (status, activity). Centre, size and facing yaw. */
export interface ScreenSpec {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  yaw: number;
  /** Index into the room list of the studio, or -1 for hall workstations (driven by city activity). */
  room: number;
  /** `main`: the Director's Main Chat wall; `board`: task boards; `monitor`: everything else. */
  kind: 'monitor' | 'main' | 'board';
}

export interface TreeSpec {
  x: number;
  y: number;
  z: number;
  /** Which tree model (0 or 1). */
  variant: number;
  scale: number;
  yaw: number;
}

const tmpColor = new Color();
const m = new Matrix4();
const q = new Quaternion();
const e = new Euler();
const s = new Vector3();
const p = new Vector3();

export class PartBuilder {
  readonly parts: Record<PartKind, BufferGeometry[]> = { solid: [], glass: [], glow: [] };
  readonly screens: ScreenSpec[] = [];
  /** Tree placements, drawn as instanced Blender cherry trees when the campus kit is loaded. */
  readonly trees: TreeSpec[] = [];
  /** True when trees should be collected as instances instead of built from primitives. */
  instancedTrees = false;

  /**
   * Adds a geometry, transformed, with one flat colour; `null` keeps the geometry's own vertex colours
   * (Blender kit pieces). Returns the number of vertices added.
   */
  add(kind: PartKind, geometry: BufferGeometry, color: string | Color | null, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1): number {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const own = color === null ? g.getAttribute('color') : undefined;
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    e.set(rx, ry, rz, 'YXZ');
    q.setFromEuler(e);
    m.compose(p.set(x, y, z), q, s.set(sx, sy, sz));
    g.applyMatrix4(m);
    const n = g.attributes.position!.count;
    const cols = new Float32Array(n * 3);
    if (own) {
      for (let i = 0; i < n; i++) {
        cols[i * 3] = own.getX(i);
        cols[i * 3 + 1] = own.getY(i);
        cols[i * 3 + 2] = own.getZ(i);
      }
    } else {
      tmpColor.set(color ?? '#ffffff');
      for (let i = 0; i < n; i++) {
        cols[i * 3] = tmpColor.r;
        cols[i * 3 + 1] = tmpColor.g;
        cols[i * 3 + 2] = tmpColor.b;
      }
    }
    g.setAttribute('color', new Float32BufferAttribute(cols, 3));
    this.parts[kind].push(g);
    return n;
  }

  /** Axis-aligned (before yaw) box standing on y (its base). */
  box(kind: PartKind, color: string | Color, w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0): void {
    this.add(kind, new BoxGeometry(w, h, d), color, x, y + h / 2, z, yaw);
  }

  /** Box between two floor points (walls, rails, strips), with its base at y. */
  beam(kind: PartKind, color: string | Color, x1: number, z1: number, x2: number, z2: number, y: number, h: number, thickness: number): void {
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 1e-4) return;
    this.add(kind, new BoxGeometry(len, h, thickness), color, (x1 + x2) / 2, y + h / 2, (z1 + z2) / 2, -Math.atan2(z2 - z1, x2 - x1));
  }

  /** Cylinder standing on y. */
  cyl(kind: PartKind, color: string | Color, rTop: number, rBottom: number, h: number, x: number, y: number, z: number, segments = 12, sx = 1, sz = 1): void {
    this.add(kind, new CylinderGeometry(rTop, rBottom, h, segments), color, x, y + h / 2, z, 0, 0, 0, sx, 1, sz);
  }

  /** Low-poly blob (foliage, sculpture), centred at y. */
  blob(kind: PartKind, color: string | Color, r: number, x: number, y: number, z: number, sy = 1): void {
    this.add(kind, new IcosahedronGeometry(r, 0), color, x, y, z, 0, 0, 0, 1, sy, 1);
  }

  screen(spec: ScreenSpec): void {
    this.screens.push(spec);
  }

  build(): Record<PartKind, BufferGeometry | null> {
    const out = {} as Record<PartKind, BufferGeometry | null>;
    for (const kind of ['solid', 'glass', 'glow'] as const) {
      const list = this.parts[kind];
      out[kind] = list.length > 0 ? mergeGeometries(list) : null;
      for (const g of list) g.dispose();
    }
    return out;
  }
}
