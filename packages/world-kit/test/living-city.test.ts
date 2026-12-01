import { describe, expect, it } from 'vitest';
import { DEPARTMENT_IDS, type DepartmentId } from '@asm/shared';
import {
  activityIntensity,
  agentIdentityColor,
  buildCityLayout,
  wallBetween,
  cellKey,
  departmentPosition,
  followerColor,
  findPath,
  hexToHsl,
  hslToHex,
  worldToCell,
} from '../src/index.ts';

describe('findPath', () => {
  const city = buildCityLayout('p', { x: 0, z: 0 }, 1);
  const cellOf = (id: DepartmentId) => worldToCell(departmentPosition(city, id).x, departmentPosition(city, id).z);
  const cells = new Map(city.tiles.map((t) => [cellKey(t.i, t.j), t]));

  it('returns an empty path for the same cell', () => {
    expect(findPath(city, { i: 0, j: 0 }, { i: 0, j: 0 })).toEqual([]);
  });

  it('reaches every department from the fountain park without crossing walls', () => {
    // an idle agent stands on the gathering ring south of the fountain
    const lounge = worldToCell(city.lounge.x, city.lounge.z + city.gatherRadius);
    for (const id of DEPARTMENT_IDS) {
      const path = findPath(city, lounge, cellOf(id));
      expect(path.length, id).toBeGreaterThan(0);
      expect(path.at(-1)!.departmentId).toBe(id);
      let prev = cells.get(cellKey(lounge.i, lounge.j))!;
      for (const t of path) {
        const di = t.i - prev.i;
        const dj = t.j - prev.j;
        expect(Math.max(Math.abs(di), Math.abs(dj))).toBe(1);
        if (di === 0 || dj === 0) expect(wallBetween(prev, t)).toBe(false);
        if (t !== path.at(-1)) expect(t.walkable).toBe(true);
        prev = t;
      }
    }
  });

  it('walks from the park into the building through the main door', () => {
    const path = findPath(city, worldToCell(city.lounge.x, city.lounge.z + city.gatherRadius), cellOf('gameplay'));
    expect(path.some((t) => t.zone === '_')).toBe(true);
    expect(path.filter((t) => t.kind === 'park').length).toBeGreaterThan(0);
  });

  it('takes the end door from the far rooms instead of walking round through the lobby', () => {
    const ring = worldToCell(city.lounge.x, city.lounge.z + city.gatherRadius);
    for (const id of ['environment', 'qa'] as const) {
      const path = findPath(city, cellOf(id), ring);
      expect(path.some((t) => t.zone === '='), id).toBe(true);
      expect(path.some((t) => t.zone === '_'), id).toBe(false);
    }
  });

  it('has a closed facade beside each end door, never a step straight into the courtyard', () => {
    const doors = city.tiles.filter((t) => t.zone === '=');
    expect(doors).toHaveLength(2);
    for (const door of doors) {
      const side = city.tiles.find((t) => t.zone === ',' && t.j === door.j && Math.abs(t.i - door.i) === 1)!;
      const x = (door.x + side.x) / 2;
      expect(city.walls.some((w) => w.x1 === x && w.x2 === x && (w.z1 + w.z2) / 2 === door.z)).toBe(true);
      const path = findPath(city, door, side);
      expect(path.map((t) => t.j)).toContain(door.j + 1);
    }
  });

  it('walks from one room to another through both doors and the hall', () => {
    const path = findPath(city, cellOf('warehouse'), cellOf('environment'));
    const doors = path.filter((t) => t.door).map((t) => t.zone);
    expect(doors).toContain('w');
    expect(doors).toContain('e');
    expect(path.some((t) => t.kind === 'hall')).toBe(true);
  });

  it('returns empty for cells outside the building', () => {
    expect(findPath(city, { i: 0, j: 0 }, { i: 60, j: 60 })).toEqual([]);
  });
});

describe('colours', () => {
  it('round-trips hex and hsl', () => {
    for (const c of ['#38bdf8', '#e879f9', '#4ade80', '#808080']) {
      expect(hslToHex(hexToHsl(c))).toBe(c);
    }
  });

  it('gives agents a stable shade near their city colour, never amber or red', () => {
    const a = agentIdentityColor('#38bdf8', 'agent-1');
    expect(agentIdentityColor('#38bdf8', 'agent-1')).toBe(a);
    const hue = hexToHsl(a).h;
    const cityHue = hexToHsl('#38bdf8').h;
    expect(Math.abs(hue - cityHue)).toBeLessThanOrEqual(36);
    for (let i = 0; i < 200; i++) {
      const h = hexToHsl(agentIdentityColor('#64748b', `id-${i}`)).h;
      expect(h >= 345 || h < 15).toBe(false);
      expect(h >= 35 && h < 60).toBe(false);
    }
  });

  it('followers share their agent shade', () => {
    const parent = agentIdentityColor('#4ade80', 'x');
    expect(Math.abs(hexToHsl(followerColor(parent)).h - hexToHsl(parent).h)).toBeLessThan(2);
  });
});

describe('activityIntensity', () => {
  it('is 0 at rest, rises and saturates below 1', () => {
    expect(activityIntensity(0)).toBe(0);
    expect(activityIntensity(4)).toBeGreaterThan(0.6);
    expect(activityIntensity(100)).toBeLessThanOrEqual(1);
    expect(activityIntensity(2)).toBeLessThan(activityIntensity(6));
  });
});
