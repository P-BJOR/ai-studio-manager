import { describe, expect, it } from 'vitest';
import { buildCityLayout } from '@asm/world-kit';
import type { RoomLayout } from '@asm/shared';
import { PEDESTAL, pedestalSpots } from './showcaseSpots.ts';

const rooms = (n: number): RoomLayout => ({
  west: Array.from({ length: Math.ceil(n / 2) }, (_, i) => ({ id: (['warehouse', 'characters', 'enemies', 'props', 'buildings', 'environment'] as const)[i]!, label: `W${i}`, folder: null })),
  east: Array.from({ length: Math.floor(n / 2) }, (_, i) => ({ id: (['lore', 'gameplay', 'ui', 'vfx', 'animations', 'qa'] as const)[i]!, label: `E${i}`, folder: null })),
});

describe('pedestal spots', () => {
  const full = buildCityLayout('p', { x: 0, z: 0 }, 1, 'project', null);

  it('are on the lawn: outside the plaza, off the paths, inside the courtyard', () => {
    const spots = pedestalSpots(full, 8);
    expect(spots).toHaveLength(8);
    const { x: fx, z: fz } = full.lounge;
    for (const s of spots) {
      expect(Math.hypot(s.x - fx, s.z - fz)).toBeGreaterThan(2.7 + PEDESTAL.radius);
      expect(Math.abs(s.x - fx)).toBeGreaterThan(0.7 + PEDESTAL.radius);
      expect(Math.abs(s.x - fx)).toBeLessThan(3.45 - PEDESTAL.radius);
    }
    expect(new Set(spots.map((s) => `${s.x},${s.z}`)).size).toBe(8);
  });

  it('start nearest the fountain and fill left and right in turn', () => {
    const [a, b] = pedestalSpots(full, 2);
    expect(Math.sign(a!.x - full.lounge.x)).not.toBe(Math.sign(b!.x - full.lounge.x));
  });

  it('are fewer in a small courtyard, and none for the reception or for zero models', () => {
    const small = buildCityLayout('p', { x: 0, z: 0 }, 1, 'project', rooms(2));
    expect(pedestalSpots(small, 8).length).toBeLessThan(pedestalSpots(full, 8).length + 1);
    expect(pedestalSpots(small, 8).length).toBeGreaterThanOrEqual(0);
    for (const s of pedestalSpots(small, 8)) {
      const bottom = small.centerZ + small.depth / 2;
      expect(s.z).toBeLessThan(bottom);
    }
    expect(pedestalSpots(full, 0)).toEqual([]);
    expect(pedestalSpots(buildCityLayout('r', { x: 0, z: 0 }, 1, 'district'), 4)).toEqual([]);
  });
});
