import { Vector3 } from 'three';
import { cellKey, findPath, worldToCell, type CityLayout, type CityTile } from '@asm/world-kit';
import type { AgentState } from '@asm/shared';
import type { AgentModel } from '../model.ts';
import { agentPositions } from '../positions.ts';

/** Animation poses shared by the procedural placeholders and the Blender rigs (clip names). */
export type Pose = 'idle' | 'walk' | 'work' | 'wait' | 'alert';

export function poseForState(state: AgentState): Pose {
  switch (state) {
    case 'working':
      return 'work';
    case 'waiting_for_director':
      return 'wait';
    case 'error':
      return 'alert';
    default:
      return 'idle';
  }
}

export interface Motion {
  pos: Vector3;
  /** Heading: forward = (sin(yaw), cos(yaw)) in x/z. */
  yaw: number;
  waypoints: Vector3[];
  targetKey: string;
  moving: boolean;
  /** Distance walked, drives gait cycles. */
  stride: number;
}

const motions = new Map<string, Motion>();
export const WALK_SPEED = { main: 1.3, follower: 2.4 } as const;

export function getMotion(agentId: string): Motion | undefined {
  return motions.get(agentId);
}

export function dropMotion(agentId: string): void {
  motions.delete(agentId);
  agentPositions.delete(agentId);
}

const cellIndex = new WeakMap<CityLayout, Map<string, CityTile>>();

function tileHeight(layout: CityLayout, x: number, z: number, fallback: number): number {
  let cells = cellIndex.get(layout);
  if (!cells) {
    cells = new Map(layout.tiles.map((t) => [cellKey(t.i, t.j), t]));
    cellIndex.set(layout, cells);
  }
  const c = worldToCell(x, z);
  return cells.get(cellKey(c.i, c.j))?.height ?? fallback;
}

function turnTowards(current: number, target: number, maxStep: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return current + Math.max(-maxStep, Math.min(maxStep, d));
}

/** Walk a main agent through corridors and doors to its stand position. Returns the updated motion. */
export function stepMainMotion(agent: AgentModel, layout: CityLayout, faceX: number, faceZ: number, dt: number): Motion {
  let m = motions.get(agent.agentId);
  const targetKey = `${cellKey(agent.cell.i, agent.cell.j)}|${agent.x.toFixed(2)},${agent.z.toFixed(2)}`;
  if (!m) {
    // First appearance: spawn at the stand position, facing the building.
    m = { pos: new Vector3(agent.x, agent.y, agent.z), yaw: Math.atan2(faceX - agent.x, faceZ - agent.z), waypoints: [], targetKey, moving: false, stride: 0 };
    motions.set(agent.agentId, m);
  }
  if (m.targetKey !== targetKey) {
    m.targetKey = targetKey;
    const route = findPath(layout, worldToCell(m.pos.x, m.pos.z), agent.cell);
    m.waypoints = route.slice(0, -1).map((t) => new Vector3(t.x, t.height, t.z));
    m.waypoints.push(new Vector3(agent.x, agent.y, agent.z));
  }
  advance(m, WALK_SPEED.main, dt, layout);
  if (!m.moving) m.yaw = turnTowards(m.yaw, Math.atan2(faceX - m.pos.x, faceZ - m.pos.z), dt * 3);
  agentPositions.set(agent.agentId, m.pos);
  return m;
}

/**
 * Assistants walk in a V formation behind their agent; when it stands at a table they step up beside it
 * (behind it would put them in the room's glass wall).
 */
export function stepFollowerMotion(agent: AgentModel, parent: Motion, layout: CityLayout, dt: number): Motion {
  let m = motions.get(agent.agentId);
  const row = Math.floor(agent.followIndex / 2) + 1;
  const sign = agent.followIndex % 2 === 0 ? 1 : -1;
  const walking = parent.waypoints.length > 0;
  const side = sign * (walking ? 0.3 : 0.3 + 0.22 * (row - 1));
  const back = walking ? -0.55 - 0.35 * (row - 1) : -0.12;
  const sin = Math.sin(parent.yaw);
  const cos = Math.cos(parent.yaw);
  // local (side, back) → world, with forward = (sin, cos) and right = (cos, -sin)
  const tx = parent.pos.x + side * cos + back * sin;
  const tz = parent.pos.z - side * sin + back * cos;
  const ty = tileHeight(layout, tx, tz, parent.pos.y);
  if (!m) {
    m = { pos: new Vector3(tx, ty, tz), yaw: parent.yaw, waypoints: [], targetKey: '', moving: false, stride: 0 };
    motions.set(agent.agentId, m);
  }
  m.waypoints = [new Vector3(tx, ty, tz)];
  // Catch up faster the further behind it is.
  const gap = Math.hypot(tx - m.pos.x, tz - m.pos.z);
  advance(m, WALK_SPEED.follower * Math.min(2, 0.6 + gap), dt, layout, 0.06);
  if (!m.moving) m.yaw = turnTowards(m.yaw, parent.yaw, dt * 4);
  agentPositions.set(agent.agentId, m.pos);
  return m;
}

function advance(m: Motion, speed: number, dt: number, layout: CityLayout, arriveRadius = 0.03): void {
  let budget = speed * Math.min(dt, 0.1);
  m.moving = false;
  while (budget > 0 && m.waypoints.length > 0) {
    const wp = m.waypoints[0]!;
    const dx = wp.x - m.pos.x;
    const dz = wp.z - m.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= arriveRadius) {
      m.pos.y = wp.y;
      m.waypoints.shift();
      continue;
    }
    const step = Math.min(budget, dist);
    m.pos.x += (dx / dist) * step;
    m.pos.z += (dz / dist) * step;
    // Step smoothly onto the tile under the walker.
    const ground = tileHeight(layout, m.pos.x, m.pos.z, wp.y);
    m.pos.y += (ground - m.pos.y) * Math.min(1, dt * 12);
    m.yaw = turnTowards(m.yaw, Math.atan2(dx, dz), dt * 8);
    m.stride += step;
    budget -= step;
    m.moving = true;
  }
}
