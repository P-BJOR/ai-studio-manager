import { cellKey, wallBetween, type CityLayout, type CityTile } from './layout.ts';

/** Grid cell coordinates (see `worldToCell`). */
export interface Cell {
  i: number;
  j: number;
}

const ORTHOGONAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const DIAGONAL = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** Cost of walking across a cell kind: walkers prefer the hall and corridors to cutting through rooms. */
const STEP_COST = { hall: 1, lobby: 1, lounge: 1.4, gallery: 1.1, room: 1.6, park: 1.05 } as const;

/**
 * Cheapest walk from one cell to another inside a building (Dijkstra on the floor grid).
 * Walls and furniture block steps; doors connect rooms to the hall. The start and goal cells may hold
 * furniture (an agent stands at a team table). Diagonal steps are allowed only where both orthogonal
 * neighbours could be crossed too, so walkers never cut wall corners.
 * Returns the cells to visit after `from`, ending with `to`; empty if from === to or unreachable.
 */
export function findPath(layout: CityLayout, from: Cell, to: Cell): CityTile[] {
  const cells = new Map(layout.tiles.map((t) => [cellKey(t.i, t.j), t]));
  const startKey = cellKey(from.i, from.j);
  const goalKey = cellKey(to.i, to.j);
  if (!cells.has(startKey) || !cells.has(goalKey) || startKey === goalKey) return [];

  const dist = new Map<string, number>([[startKey, 0]]);
  const prev = new Map<string, string>();
  const open: { key: string; cost: number }[] = [{ key: startKey, cost: 0 }];
  const done = new Set<string>();

  while (open.length > 0) {
    open.sort((a, b) => a.cost - b.cost);
    const { key } = open.shift()!;
    if (done.has(key)) continue;
    done.add(key);
    if (key === goalKey) break;
    const tile = cells.get(key)!;
    const free = (t: CityTile) => t.walkable || cellKey(t.i, t.j) === goalKey || cellKey(t.i, t.j) === startKey;
    const step = (a: CityTile, b: CityTile) => free(a) && free(b) && !wallBetween(a, b);
    const relax = (n: CityTile, length: number) => {
      const nk = cellKey(n.i, n.j);
      if (done.has(nk)) return;
      const cost = dist.get(key)! + length * STEP_COST[n.kind];
      if (cost < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, cost);
        prev.set(nk, key);
        open.push({ key: nk, cost });
      }
    };
    for (const [di, dj] of ORTHOGONAL) {
      const n = cells.get(cellKey(tile.i + di, tile.j + dj));
      if (n && step(tile, n)) relax(n, 1);
    }
    for (const [di, dj] of DIAGONAL) {
      const n = cells.get(cellKey(tile.i + di, tile.j + dj));
      const a = cells.get(cellKey(tile.i + di, tile.j));
      const b = cells.get(cellKey(tile.i, tile.j + dj));
      if (n && a && b && a.walkable && b.walkable && step(tile, a) && step(a, n) && step(tile, b) && step(b, n)) relax(n, Math.SQRT2);
    }
  }

  if (!prev.has(goalKey)) return [];
  const out: CityTile[] = [];
  for (let k: string | undefined = goalKey; k && k !== startKey; k = prev.get(k)) out.push(cells.get(k)!);
  return out.reverse();
}
