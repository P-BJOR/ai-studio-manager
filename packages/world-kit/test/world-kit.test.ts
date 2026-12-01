import { describe, expect, it } from 'vitest';
import { DEPARTMENT_IDS } from '@asm/shared';
import {
  agentSlotOffsets,
  buildCityLayout,
  campusCenters,
  GATHER_RADIUS,
  islandRect,
  canStep,
  cellKey,
  departmentPosition,
  departmentRoom,
  hex,
  hexDistance,
  hexKey,
  hexRing,
  hexSpiral,
  hexToWorld,
  loungePosition,
  hqLobbyPosition,
  PARK_HEIGHT,
  mulberry32,
  STUDIO_BLUEPRINT,
  studioBlueprint,
  STUDIO_SIZE,
  worldToCell,
  worldToHex,
} from '../src/index.ts';

describe('hex math', () => {
  it('rings and spirals have the right sizes', () => {
    expect(hexRing(hex(0, 0), 0)).toHaveLength(1);
    expect(hexRing(hex(0, 0), 1)).toHaveLength(6);
    expect(hexRing(hex(0, 0), 3)).toHaveLength(18);
    expect(hexSpiral(hex(0, 0), 3)).toHaveLength(37);
  });

  it('ring members are at the exact distance and unique', () => {
    const ring = hexRing(hex(2, -1), 2);
    expect(ring.every((h) => hexDistance(h, hex(2, -1)) === 2)).toBe(true);
    expect(new Set(ring.map(hexKey)).size).toBe(ring.length);
  });

  it('round-trips world coordinates', () => {
    for (const h of hexSpiral(hex(0, 0), 4)) {
      const { x, z } = hexToWorld(h, 1);
      expect(worldToHex(x, z, 1)).toEqual(h);
      expect(worldToHex(x + 0.3, z - 0.3, 1)).toEqual(h);
    }
  });
});

describe('studio blueprint', () => {
  it('is rectangular', () => {
    for (const row of STUDIO_BLUEPRINT) expect(row).toHaveLength(STUDIO_SIZE.width);
  });

  it('has one main room with a door for each of the 13 departments', () => {
    const city = buildCityLayout('p1', { x: 0, z: 0 }, 42);
    for (const id of DEPARTMENT_IDS) {
      const room = departmentRoom(city, id);
      expect(room, id).toBeDefined();
      expect(room!.departmentId).toBe(id);
      const doorCell = city.tiles.find((t) => t.x === room!.door.x && t.z === room!.door.z)!;
      expect(doorCell.door).toBe(true);
    }
    expect(departmentRoom(city, 'hq')!.name).toBe('director');
  });

  it('is a horseshoe: art and content on the west arm, design and tech on the east arm', () => {
    const city = buildCityLayout('p1', { x: 0, z: 0 }, 42);
    const west = ['warehouse', 'characters', 'enemies', 'props', 'buildings', 'environment'] as const;
    const east = ['lore', 'gameplay', 'ui', 'vfx', 'animations', 'qa'] as const;
    for (const id of west) expect(departmentPosition(city, id).x, id).toBeLessThan(city.centerX - 5);
    for (const id of east) expect(departmentPosition(city, id).x, id).toBeGreaterThan(city.centerX + 5);
    // neighbours in the blueprint are neighbours in the building
    expect(Math.abs(departmentPosition(city, 'characters').z - departmentPosition(city, 'enemies').z)).toBe(3);
    expect(Math.abs(departmentPosition(city, 'ui').z - departmentPosition(city, 'vfx').z)).toBe(3);
    // the courtyard between the arms is an open park with the fountain where idle agents gather
    // the doorsteps outside the end doors (south of the footprint) are not part of the courtyard
    const park = city.tiles.filter((t) => t.kind === 'park' && t.z < city.centerZ + city.depth / 2 - 0.5);
    expect(park.length).toBeGreaterThan(100);
    expect(park.every((t) => t.x > city.centerX - 5 && t.x < city.centerX + 5)).toBe(true);
    expect(city.gatherRadius).toBe(GATHER_RADIUS);
    expect(park.some((t) => !t.walkable)).toBe(true); // the fountain
  });

  it('puts headquarters at the base of the horseshoe, north of the park', () => {
    const city = buildCityLayout('p1', { x: 0, z: 0 }, 42);
    const hq = departmentPosition(city, 'hq');
    const lounge = loungePosition(city);
    for (const id of DEPARTMENT_IDS) {
      if (id === 'hq') continue;
      expect(departmentPosition(city, id).z).toBeGreaterThan(hq.z);
    }
    expect(Math.abs(lounge.x - city.centerX)).toBeLessThan(1);
    // the fountain stands in the courtyard south of headquarters
    expect(lounge.z - city.centerZ).toBeGreaterThan(0);
    expect(lounge.z - city.centerZ).toBeLessThan(3);
    const hqRooms = city.rooms.filter((r) => r.departmentId === 'hq');
    expect(hqRooms.map((r) => r.name).sort()).toEqual(['conference', 'director', 'meeting', 'planning', 'project-management']);
    expect(Math.max(...hqRooms.map((r) => r.maxZ))).toBeLessThan(lounge.z);
  });

  it('is deterministic for the same seed; rooms never depend on the seed (B1)', () => {
    const a = buildCityLayout('p', { x: 28, z: 0 }, 7);
    const b = buildCityLayout('p', { x: 28, z: 0 }, 7);
    const c = buildCityLayout('p', { x: 28, z: 0 }, 8);
    expect(a).toEqual(b);
    expect(a.tiles.map((t) => t.variant)).not.toEqual(c.tiles.map((t) => t.variant));
    expect(a.rooms).toEqual(c.rooms);
    expect(a.walls).toEqual(c.walls);
  });

  it('walls separate rooms from the hall except at doors', () => {
    const city = buildCityLayout('p', { x: 0, z: 0 }, 1);
    const cells = new Map(city.tiles.map((t) => [cellKey(t.i, t.j), t]));
    const room = departmentRoom(city, 'vfx')!;
    const door = cells.get(cellKey(room.door.x, room.door.z))!;
    const outside = cells.get(cellKey(room.door.x + room.door.dx, room.door.z + room.door.dz))!;
    expect(outside.kind).toBe('hall');
    expect(canStep(door, outside)).toBe(true);
    const plain = city.tiles.find((t) => t.zone === 'v' && !t.door && cells.get(cellKey(t.i - 1, t.j))?.kind === 'hall')!;
    expect(canStep(plain, cells.get(cellKey(plain.i - 1, plain.j))!)).toBe(false);
    expect(city.walls.some((w) => w.exterior)).toBe(true);
  });

  it('puts the HQ lobby between headquarters and the park, and the gathering ring on the lawn', () => {
    const city = buildCityLayout('p1', { x: 0, z: 0 }, 42);
    const lobby = hqLobbyPosition(city);
    const cell = city.tiles.find((t) => t.i === worldToCell(lobby.x, lobby.z).i && t.j === worldToCell(lobby.x, lobby.z).j)!;
    expect(['hall', 'lobby']).toContain(cell.kind);
    expect(lobby.z).toBeGreaterThan(departmentPosition(city, 'hq').z);
    expect(lobby.z).toBeLessThan(loungePosition(city).z);
    expect(loungePosition(city).y).toBe(PARK_HEIGHT);
  });

  it('builds a small reception pavilion without departments', () => {
    const d = buildCityLayout('unassigned', { x: 0, z: 40 }, 1, 'district');
    expect(d.tiles).toHaveLength(35);
    expect(d.tiles.some((t) => t.departmentId)).toBe(false);
    expect(d.rooms).toHaveLength(0);
  });

  it('maps world points to cells', () => {
    expect(worldToCell(3.4, -2.6)).toEqual({ i: 3, j: -3 });
    expect(worldToCell(-0.2, 0.2)).toEqual({ i: 0, j: 0 });
  });
});

describe('campus plan', () => {
  it('gives every studio its own island with water between them', () => {
    const { projects, reception } = campusCenters(7);
    const islands = [...projects.map((c, i) => buildCityLayout(`p${i}`, c, i)), buildCityLayout('u', reception, 1, 'district')].map(islandRect);
    for (let a = 0; a < islands.length; a++) {
      for (let b = a + 1; b < islands.length; b++) {
        const A = islands[a]!;
        const B = islands[b]!;
        const gapX = Math.abs(A.x - B.x) - A.hw - B.hw;
        const gapZ = Math.abs(A.z - B.z) - A.hd - B.hd;
        expect(Math.max(gapX, gapZ)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('studio footprints never overlap and keep a street between them', () => {
    const { projects, reception } = campusCenters(7);
    expect(projects).toHaveLength(7);
    for (let a = 0; a < projects.length; a++) {
      for (let b = a + 1; b < projects.length; b++) {
        const dx = Math.abs(projects[a]!.x - projects[b]!.x);
        const dz = Math.abs(projects[a]!.z - projects[b]!.z);
        expect(dx >= STUDIO_SIZE.width + 4 || dz >= STUDIO_SIZE.depth + 4).toBe(true);
      }
      expect(reception.z - projects[a]!.z).toBeGreaterThan(STUDIO_SIZE.depth / 2 + 3);
    }
    for (const p of projects) expect(Number.isInteger(p.x) && Number.isInteger(p.z)).toBe(true);
  });

  it('starts with the reception alone and centres a single studio', () => {
    expect(campusCenters(0)).toEqual({ projects: [], reception: { x: 0, z: 0 } });
    expect(campusCenters(1).projects).toEqual([{ x: 0, z: 0 }]);
  });
});

describe('agent slots', () => {
  it('returns distinct offsets', () => {
    const offs = agentSlotOffsets(10);
    expect(offs).toHaveLength(10);
    expect(new Set(offs.map((o) => `${o.x.toFixed(3)},${o.z.toFixed(3)}`)).size).toBe(10);
  });
});

describe('rng', () => {
  it('is deterministic', () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('city colours', () => {
  it('cycles through distinct palette colours', async () => {
    const { cityColor, CITY_PALETTE } = await import('../src/index.ts');
    expect(new Set(CITY_PALETTE).size).toBe(CITY_PALETTE.length);
    expect(cityColor(0)).toBe(CITY_PALETTE[0]);
    expect(cityColor(CITY_PALETTE.length)).toBe(CITY_PALETTE[0]);
    expect(cityColor(1)).not.toBe(cityColor(0));
  });
});

describe('studio blueprint from room counts (ADR-038)', () => {
  const classic = [
    'ccccmmmdddddpppssss', 'ccccmmmdddddpppssss', 'ccCcmMmddDddpPpsSss', 'aaaa...........aaaa', 'aaaa....___....aaaa',
    'wwww.,,,,,,,,,.llll', 'wwwW.,,,,,,,,,.Llll', 'wwww.,,,,,,,,,.llll', 'kkkk.,,,,,,,,,.gggg', 'kkkK.,,,,,,,,,.Gggg', 'kkkk.,,,,,,,,,.gggg',
    'nnnn.,,,,,,,,,.uuuu', 'nnnN.,,,,*,,,,.Uuuu', 'nnnn.,,,***,,,.uuuu', 'oooo.,,,,*,,,,.vvvv', 'oooO.,,,,,,,,,.Vvvv', 'oooo.,,,,,,,,,.vvvv',
    'bbbb.,,,,,,,,,.iiii', 'bbbB.,,,,,,,,,.Iiii', 'bbbb.,,,,,,,,,.iiii', 'eeee.,,,,,,,,,.qqqq', 'eeeE.,,,,,,,,,.Qqqq', 'eeee=,,,,,,,,,=qqqq',
  ];

  it('is identical to the classic blueprint with six rooms on each arm', () => {
    expect(studioBlueprint(6, 6)).toEqual(classic);
    expect(STUDIO_BLUEPRINT).toEqual(classic);
  });

  it('shrinks with fewer rooms, never below two rooms of height, never past six per arm', () => {
    expect(studioBlueprint(3, 3)).toHaveLength(5 + 9);
    expect(studioBlueprint(1, 1)).toHaveLength(5 + 6);
    expect(studioBlueprint(0, 0)).toHaveLength(5 + 6);
    expect(studioBlueprint(9, 9)).toEqual(classic);
    for (const [w, e] of [[6, 6], [4, 2], [1, 5], [0, 3], [3, 3]] as const) for (const row of studioBlueprint(w, e)) expect(row).toHaveLength(STUDIO_SIZE.width);
  });

  it('gives each arm its own end door and keeps one fountain in the courtyard', () => {
    const plan = studioBlueprint(4, 2);
    expect(plan.join('').split('=')).toHaveLength(3);
    expect(plan.join('').split('*')).toHaveLength(6);
    expect(plan[plan.length - 1]).toContain(',');
  });

  it('builds rooms from a layout: slot ids, labels order and a smaller building', () => {
    const layout = {
      west: [{ id: 'props', label: 'Invoices', folder: 'invoices' }, { id: 'ui', label: 'Contracts', folder: 'contracts' }],
      east: [{ id: 'qa', label: 'Plans', folder: 'plans' }],
    } as const;
    const city = buildCityLayout('p', { x: 0, z: 0 }, 1, 'project', { west: [...layout.west], east: [...layout.east] });
    expect(city.depth).toBeLessThan(STUDIO_SIZE.depth);
    const rooms = city.rooms.filter((r) => r.departmentId !== 'hq').map((r) => r.departmentId).sort();
    expect(rooms).toEqual(['props', 'qa', 'ui']);
    const props = departmentPosition(city, 'props');
    const ui = departmentPosition(city, 'ui');
    const qa = departmentPosition(city, 'qa');
    expect(props.x).toBeLessThan(city.centerX);
    expect(qa.x).toBeGreaterThan(city.centerX);
    expect(ui.z).toBeGreaterThan(props.z);
    // a department without a room falls back to the fountain
    expect(departmentPosition(city, 'vfx')).toEqual({ ...loungePosition(city), y: expect.any(Number) });
  });
});
