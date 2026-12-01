import { PARK_HEIGHT, type CityLayout } from '@asm/world-kit';

export interface PedestalSpot {
  x: number;
  y: number;
  z: number;
  /** Turns the model to face the fountain. */
  yaw: number;
}

/** Pedestals are small round plinths; the model stands on top. */
export const PEDESTAL = { radius: 0.3, height: 0.24 } as const;

const X_OFFSETS = [2.2, 3.0] as const;
const Z_OFFSETS = [3.7, 5.0, 6.3, 7.6, 8.9] as const;

/**
 * Where the pedestals of a studio's courtyard stand: on the lawns beside the paths, outside the fountain
 * plaza and clear of the benches, lamps and flower beds, nearest the fountain first and the two sides
 * in turn so the courtyard looks balanced with any number of models. Fewer spots when the courtyard is small.
 */
export function pedestalSpots(layout: CityLayout, count: number): PedestalSpot[] {
  if (count <= 0 || layout.kind !== 'project') return [];
  const { x: fx, z: fz } = layout.lounge;
  const bottom = layout.centerZ + layout.depth / 2 - 0.5; // the courtyard ends where the footprint does
  const park = layout.tiles.filter((t) => t.kind === 'park' && t.z < bottom);
  if (park.length === 0) return [];
  const zMin = Math.min(...park.map((t) => t.z)) - 0.5;
  const zMax = Math.max(...park.map((t) => t.z)) + 0.5;
  const spots: PedestalSpot[] = [];
  for (const dz of Z_OFFSETS) {
    for (const dx of X_OFFSETS) {
      for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]] as const) {
        const x = fx + dx * sx;
        const z = fz + dz * sz;
        if (z < zMin + 0.9 || z > zMax - 0.9) continue;
        spots.push({ x, y: PARK_HEIGHT, z, yaw: Math.atan2(fx - x, fz - z) });
      }
    }
  }
  // Nearest the fountain first, left and right in turn.
  const near = (s: PedestalSpot) => Math.hypot(s.x - fx, s.z - fz);
  spots.sort((a, b) => near(a) - near(b)); // stable: ties keep the left-right order above
  return spots.slice(0, count);
}
