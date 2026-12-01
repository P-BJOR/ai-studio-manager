import { describe, expect, it } from 'vitest';
import type { RoomLayout } from '@asm/shared';
import { addRoom, flipRoom, moveRoom, nudgeRoom, removeRoom, roomCount, unlinkedFolders, updateRoom } from './roomEdit.ts';

const room = (id: RoomLayout['west'][number]['id'], label: string) => ({ id, label, folder: label.toLowerCase() });
const base = (): RoomLayout => ({ west: [room('warehouse', 'A'), room('characters', 'B'), room('enemies', 'C')], east: [room('lore', 'D')] });
const labels = (l: RoomLayout) => [l.west.map((r) => r.label).join(''), l.east.map((r) => r.label).join('')];

describe('room layout edits', () => {
  it('moves a room within an arm and to the other arm', () => {
    expect(labels(moveRoom(base(), { side: 'west', index: 0 }, { side: 'west', index: 3 }))).toEqual(['BCA', 'D']);
    expect(labels(moveRoom(base(), { side: 'west', index: 2 }, { side: 'west', index: 0 }))).toEqual(['CAB', 'D']);
    expect(labels(moveRoom(base(), { side: 'west', index: 1 }, { side: 'east', index: 0 }))).toEqual(['AC', 'BD']);
    expect(labels(flipRoom(base(), { side: 'east', index: 0 }))).toEqual(['ABCD', '']);
  });

  it('swaps instead of overflowing a full arm', () => {
    const full: RoomLayout = { west: ['A', 'B', 'C', 'D', 'E', 'F'].map((l, i) => room((['warehouse', 'characters', 'enemies', 'props', 'buildings', 'environment'] as const)[i]!, l)), east: [room('lore', 'X')] };
    const moved = moveRoom(full, { side: 'east', index: 0 }, { side: 'west', index: 2 });
    expect(labels(moved)).toEqual(['ABXDEF', 'C']);
    expect(roomCount(moved)).toBe(7);
  });

  it('nudges, renames, relinks and removes', () => {
    expect(labels(nudgeRoom(base(), { side: 'west', index: 0 }, 1))).toEqual(['BAC', 'D']);
    expect(nudgeRoom(base(), { side: 'west', index: 0 }, -1)).toEqual(base());
    expect(updateRoom(base(), { side: 'east', index: 0 }, { label: 'Plans', folder: 'plans/2026' }).east[0]).toMatchObject({ id: 'lore', label: 'Plans', folder: 'plans/2026' });
    expect(labels(removeRoom(base(), { side: 'west', index: 1 }))).toEqual(['AC', 'D']);
  });

  it('adds rooms with an unused slot, up to six per arm and twelve in all', () => {
    let layout = base();
    for (let i = 0; i < 20; i++) layout = addRoom(layout, i % 2 ? 'west' : 'east');
    expect(layout.west.length).toBe(6);
    expect(layout.east.length).toBe(6);
    expect(new Set([...layout.west, ...layout.east].map((r) => r.id)).size).toBe(12);
    expect(addRoom(layout, 'west')).toEqual(layout);
  });

  it('never changes its input', () => {
    const input = base();
    const copy = JSON.stringify(input);
    moveRoom(input, { side: 'west', index: 0 }, { side: 'east', index: 0 });
    addRoom(input, 'east');
    removeRoom(input, { side: 'west', index: 0 });
    updateRoom(input, { side: 'west', index: 0 }, { label: 'Z' });
    expect(JSON.stringify(input)).toBe(copy);
  });

  it('suggests folders that no room shows yet', () => {
    expect(unlinkedFolders(base(), ['a', 'Z', 'b'])).toEqual(['Z']);
  });
});
